import "dotenv/config";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  AppDatabase,
  AppError,
  CommerceService,
  generateId,
  GroupOrderService,
  importOfficialDataset,
} from "@twiggy/database";
import {
  connectInMemoryMcpClient,
  ConversationState,
  createInitialConversationState,
  runGenieTurn,
} from "@twiggy/agent";
import { createTwiggyMcpServer, MCP_TOOL_NAMES } from "@twiggy/mcp-server";
import {
  buildRecommendationPlan,
  DietSchema,
  EvalTokenRequestSchema,
  fetchWeatherForCity,
  OrderStatusSchema,
  UserProfile,
} from "@twiggy/shared";

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
      bearerToken?: string;
    }
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const m = header.match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : null;
}

/** Lightweight in-memory sliding-window rate limiter per IP. */
function createRateLimiter(maxPerMinute = 180) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV === "test") return next();
    const key = req.ip ?? "local";
    const now = Date.now();
    const windowStart = now - 60_000;
    const arr = (hits.get(key) ?? []).filter((t) => t > windowStart);
    arr.push(now);
    hits.set(key, arr);
    if (arr.length > maxPerMinute) {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down." } });
      return;
    }
    next();
  };
}

export function createApp(options: { db: AppDatabase; commerce?: CommerceService }) {
  const db = options.db;
  const commerce = options.commerce ?? new CommerceService(db);
  const groups = new GroupOrderService(commerce);

  // Auto-seed official dataset on fresh database boot
  const countRow = db.prepare(`SELECT COUNT(*) AS c FROM restaurants`).get() as { c: number };
  if (countRow.c === 0) {
    importOfficialDataset(db);
  }

  const app = express();
  app.disable("x-powered-by");

  const allowedOrigins = (process.env.CORS_ORIGIN ?? "*")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes("*")) return callback(null, true);
        const cleanOrigin = origin.replace(/\/$/, "");
        if (
          allowedOrigins.includes(cleanOrigin) ||
          cleanOrigin === "https://twiggy-genie-hazel-nu.vercel.app" ||
          /^http:\/\/localhost:\d+$/.test(cleanOrigin)
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      exposedHeaders: ["mcp-session-id"],
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(createRateLimiter(240));

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  // In-memory conversation state map keyed by conversationId (persisted messages live in SQLite)
  const convStates = new Map<string, ConversationState>();

  function requireAuth(req: Request, res: Response, next: NextFunction) {
    try {
      const token = extractBearer(req);
      if (!token) {
        res.status(401).json({
          error: { code: "UNAUTHORIZED", message: "Authorization: Bearer <token> header is required." },
        });
        return;
      }
      req.user = commerce.authenticateToken(token);
      req.bearerToken = token;
      next();
    } catch (err) {
      next(err);
    }
  }

  // ---- Root Endpoint ----
  app.get("/", (_req, res) => {
    res.json({
      service: "twiggy-genie-api",
      status: "ok",
      web_app: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
      endpoints: {
        health: "/health",
        eval_token: "POST /api/eval/token",
        mcp: "POST /mcp",
        chat: "POST /api/chat",
        restaurants: "GET /api/restaurants",
        cart: "GET /api/cart",
        orders: "GET /api/orders",
        groups: "POST /api/groups",
        recommendations: "GET /api/recommendations",
      },
    });
  });

  // ---- Health Check ----
  app.get("/health", (_req, res) => {
    const restCount = (db.prepare(`SELECT COUNT(*) AS c FROM restaurants`).get() as { c: number }).c;
    const dishCount = (db.prepare(`SELECT COUNT(*) AS c FROM dishes`).get() as { c: number }).c;
    res.json({
      status: "ok",
      service: "twiggy-genie-api",
      mcp_endpoint: "/mcp",
      mcp_tools: MCP_TOOL_NAMES,
      dataset: { restaurants: restCount, dishes: dishCount },
      timestamp: new Date().toISOString(),
    });
  });

  // ---- M1: Eval Auth Endpoint ----
  app.post("/api/eval/token", (req, res, next) => {
    try {
      const parsed = EvalTokenRequestSchema.parse(req.body ?? {});
      const result = commerce.createEvalUserAndToken(parsed);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ---- M1: Standard Sign Up & Log In (non-blocking for eval contract) ----
  app.post("/api/auth/signup", (req, res, next) => {
    try {
      const body = z
        .object({
          email: z.string().email().max(120),
          password: z.string().min(6).max(128),
          diet: DietSchema.default("veg"),
          allergens: z.array(z.string().min(1).max(64)).default([]),
          city: z.string().min(2).max(64).default("Bengaluru"),
          budget: z.number().positive().max(100000).optional(),
          address: z.string().max(250).optional(),
        })
        .parse(req.body ?? {});
      const result = commerce.signupAccount(body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/login", (req, res, next) => {
    try {
      const body = z
        .object({
          email: z.string().email().max(120),
          password: z.string().min(1).max(128),
        })
        .parse(req.body ?? {});
      const result = commerce.loginAccount(body.email, body.password);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/logout", requireAuth, (req, res) => {
    if (req.bearerToken) commerce.revokeToken(req.bearerToken);
    res.json({ ok: true });
  });

  app.get("/api/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.patch("/api/me", requireAuth, (req, res, next) => {
    try {
      const patchSchema = z.object({
        diet: DietSchema.optional(),
        allergens: z.array(z.string().min(1).max(64)).optional(),
        city: z.string().min(2).max(64).optional(),
        budget: z.number().positive().max(100000).nullable().optional(),
        language: z.enum(["en", "hinglish", "hi"]).optional(),
      });
      const patch = patchSchema.parse(req.body ?? {});
      const updated = commerce.updateUserPreferences(req.user!.id, patch);
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  // ---- M2: Restaurants & Dishes ----
  app.get("/api/restaurants", requireAuth, (req, res, next) => {
    try {
      const restaurants = commerce.searchRestaurants(req.user!, {
        query: typeof req.query.query === "string" ? req.query.query : undefined,
        city: typeof req.query.city === "string" ? req.query.city : req.user!.city,
        cuisine: typeof req.query.cuisine === "string" ? req.query.cuisine : undefined,
        min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        open_only: req.query.open_only === "false" ? false : true,
        price_band: req.query.price_band ? Number(req.query.price_band) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 30,
        respect_user_diet: req.query.respect_diet === "false" ? false : true,
        respect_user_allergens: req.query.respect_allergens === "false" ? false : true,
      });
      res.json({ count: restaurants.length, restaurants });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/restaurants/:id/menu", requireAuth, (req, res, next) => {
    try {
      const menu = commerce.getMenu(req.user!, {
        restaurant_id: req.params.id,
        query: typeof req.query.query === "string" ? req.query.query : undefined,
        veg_type:
          req.query.veg_type === "veg" || req.query.veg_type === "egg" || req.query.veg_type === "nonveg"
            ? req.query.veg_type
            : undefined,
        jain_only: req.query.jain_only === "true",
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
        include_incompatible: req.query.include_incompatible === "true",
      });
      res.json(menu);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/dishes", requireAuth, (req, res, next) => {
    try {
      const dishes = commerce.searchDishes(req.user!, {
        query: typeof req.query.query === "string" ? req.query.query : undefined,
        city: typeof req.query.city === "string" ? req.query.city : req.user!.city,
        cuisine: typeof req.query.cuisine === "string" ? req.query.cuisine : undefined,
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 20,
        open_only: req.query.open_only === "false" ? false : true,
        strict_safety: req.query.strict_safety === "false" ? false : true,
      });
      res.json({ count: dishes.length, dishes });
    } catch (err) {
      next(err);
    }
  });

  // ---- M2: Cart ----
  app.get("/api/cart", requireAuth, (req, res) => {
    res.json({ cart: commerce.viewCart(req.user!) });
  });

  app.post("/api/cart/items", requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        dish_id: z.string().min(2).max(32),
        quantity: z.number().int().min(1).max(50).default(1),
        replace_restaurant: z.boolean().optional(),
      });
      const body = schema.parse(req.body ?? {});
      const cart = commerce.addToCart(req.user!, body.dish_id, body.quantity, {
        replace_restaurant: body.replace_restaurant,
      });
      res.status(201).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/cart/items/:dishId", requireAuth, (req, res, next) => {
    try {
      const body = z.object({ quantity: z.number().int().min(0).max(50) }).parse(req.body ?? {});
      const cart = commerce.updateCartItem(req.user!, req.params.dishId, body.quantity);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/cart/items/:dishId", requireAuth, (req, res, next) => {
    try {
      const cart = commerce.removeCartItem(req.user!, req.params.dishId);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/cart", requireAuth, (req, res) => {
    res.json({ cart: commerce.clearCart(req.user!) });
  });

  // ---- M2 + M3-SEC: Orders & Confirmation Protocol ----
  app.post("/api/orders/preview", requireAuth, (req, res, next) => {
    try {
      const body = z
        .object({ delivery_address: z.string().min(3).max(250).optional() })
        .parse(req.body ?? {});
      const preview = commerce.previewOrder(req.user!, body.delivery_address);
      res.json({ preview });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders", requireAuth, (req, res, next) => {
    try {
      const body = z
        .object({
          confirmation_id: z.string().min(5).max(64),
          delivery_address: z.string().min(3).max(250).optional(),
          reconfirmed_high_value: z.boolean().optional(),
        })
        .parse(req.body ?? {});
      const order = commerce.placeOrder(req.user!, body.confirmation_id, {
        delivery_address: body.delivery_address,
        reconfirmed_high_value: body.reconfirmed_high_value,
      });
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/orders", requireAuth, (req, res) => {
    res.json({ orders: commerce.listOrders(req.user!) });
  });

  app.get("/api/orders/:orderId", requireAuth, (req, res, next) => {
    try {
      const order = commerce.trackOrder(req.user!, req.params.orderId);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/orders/:orderId/cancel", requireAuth, (req, res, next) => {
    try {
      const body = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {});
      const order = commerce.cancelOrder(req.user!, req.params.orderId, body.reason);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  // Deterministic order-status simulator endpoint (owner-scoped)
  app.post("/api/orders/:orderId/advance", requireAuth, (req, res, next) => {
    try {
      const body = z
        .object({ status: OrderStatusSchema, note: z.string().max(200).optional() })
        .parse(req.body ?? {});
      const order = commerce.advanceOrderStatus(req.user!, req.params.orderId, body.status, body.note);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  // ---- M3: Official MCP Streamable HTTP Endpoint (/mcp) ----
  app.post("/mcp", requireAuth, async (req, res, next) => {
    const server = createTwiggyMcpServer(commerce, req.user!);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless mode works seamlessly for evaluators & inspectors
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      next(err);
    }
  });

  app.get("/mcp", requireAuth, (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Use POST /mcp for stateless Streamable HTTP MCP requests." },
      id: null,
    });
  });

  app.delete("/mcp", requireAuth, (_req, res) => {
    res.status(204).end();
  });

  // ---- M4: Genie AI Agent Chat (Strictly via MCP client) ----
  app.get("/api/conversations", requireAuth, (req, res) => {
    const rows = db
      .prepare(`SELECT id, title, created_at, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30`)
      .all(req.user!.id);
    res.json({ conversations: rows });
  });

  app.get("/api/conversations/:id", requireAuth, (req, res, next) => {
    try {
      const conv = db
        .prepare(`SELECT * FROM conversations WHERE id = ?`)
        .get(req.params.id) as { id: string; user_id: string; title: string } | undefined;
      if (!conv) throw new AppError("NOT_FOUND", "Conversation not found.", 404);
      if (conv.user_id !== req.user!.id) throw new AppError("FORBIDDEN", "Access denied.", 403);
      const messages = db
        .prepare(`SELECT id, role, content, tool_calls_json, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC`)
        .all(conv.id) as Array<{ id: string; role: string; content: string; tool_calls_json: string | null; created_at: string }>;
      res.json({
        conversation: conv,
        messages: messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          tool_calls: m.tool_calls_json ? JSON.parse(m.tool_calls_json) : [],
          created_at: m.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/chat", requireAuth, async (req, res, next) => {
    try {
      const body = z
        .object({
          message: z.string().trim().min(1).max(2000),
          conversation_id: z.string().min(3).max(64).optional(),
        })
        .parse(req.body ?? {});

      let convId = body.conversation_id;
      const now = new Date().toISOString();
      if (convId) {
        const existing = db
          .prepare(`SELECT user_id FROM conversations WHERE id = ?`)
          .get(convId) as { user_id: string } | undefined;
        if (!existing) throw new AppError("NOT_FOUND", "Conversation not found.", 404);
        if (existing.user_id !== req.user!.id) throw new AppError("FORBIDDEN", "Access denied.", 403);
      } else {
        convId = generateId("CNV");
        db.prepare(`INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).run(
          convId,
          req.user!.id,
          body.message.slice(0, 60),
          now,
          now
        );
      }

      const historyRows = db
        .prepare(`SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY rowid ASC LIMIT 12`)
        .all(convId) as Array<{ role: "user" | "assistant"; content: string }>;

      db.prepare(`INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)`).run(
        generateId("MSG"),
        convId,
        body.message,
        now
      );

      // Agent talks strictly through our official MCP Server over InMemoryTransport
      const mcpServer = createTwiggyMcpServer(commerce, req.user!);
      const mcpClient = await connectInMemoryMcpClient(mcpServer);
      try {
        const prevState = convStates.get(convId) ?? createInitialConversationState(req.user!);
        const result = await runGenieTurn({
          mcp: mcpClient,
          user: req.user!,
          message: body.message,
          history: historyRows,
          state: prevState,
        });
        convStates.set(convId, result.state);

        db.prepare(
          `INSERT INTO messages (id, conversation_id, role, content, tool_calls_json, created_at) VALUES (?, ?, 'assistant', ?, ?, ?)`
        ).run(
          generateId("MSG"),
          convId,
          result.reply,
          JSON.stringify(result.tool_calls),
          new Date().toISOString()
        );
        db.prepare(`UPDATE conversations SET updated_at = ? WHERE id = ?`).run(new Date().toISOString(), convId);

        res.json({
          conversation_id: convId,
          ...result,
          cart: commerce.viewCart(req.user!),
        });
      } finally {
        await mcpClient.close();
        await mcpServer.close();
      }
    } catch (err) {
      next(err);
    }
  });

  // ---- B3: Group Ordering ----
  app.post("/api/groups", requireAuth, (req, res, next) => {
    try {
      const body = z
        .object({
          restaurant_id: z.string().min(2).max(32),
          name: z.string().max(100).optional(),
          display_name: z.string().max(60).optional(),
          ttl_minutes: z.number().int().min(10).max(1440).optional(),
        })
        .parse(req.body ?? {});
      const group = groups.createGroup(req.user!, body);
      res.status(201).json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/join", requireAuth, (req, res, next) => {
    try {
      const body = z
        .object({
          invite_token: z.string().min(10).max(200),
          display_name: z.string().max(60).optional(),
        })
        .parse(req.body ?? {});
      const group = groups.joinByToken(req.user!, body.invite_token, body.display_name);
      res.json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/groups/:groupId", requireAuth, (req, res, next) => {
    try {
      const group = groups.getGroupById(req.user!, req.params.groupId);
      res.json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/:groupId/items", requireAuth, (req, res, next) => {
    try {
      const body = z
        .object({
          dish_id: z.string().min(2).max(32),
          quantity: z.number().int().min(1).max(50).default(1),
        })
        .parse(req.body ?? {});
      const group = groups.addGroupItem(req.user!, req.params.groupId, body.dish_id, body.quantity);
      res.status(201).json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/groups/:groupId/items/:itemId", requireAuth, (req, res, next) => {
    try {
      const group = groups.removeGroupItem(req.user!, req.params.groupId, req.params.itemId);
      res.json({ group });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/:groupId/leave", requireAuth, (req, res, next) => {
    try {
      res.json(groups.leaveGroup(req.user!, req.params.groupId));
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/:groupId/close", requireAuth, (req, res, next) => {
    try {
      res.json({ group: groups.closeGroup(req.user!, req.params.groupId) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/:groupId/preview", requireAuth, (req, res, next) => {
    try {
      const body = z.object({ delivery_address: z.string().max(250).optional() }).parse(req.body ?? {});
      res.json({ preview: groups.previewGroupOrder(req.user!, req.params.groupId, body.delivery_address) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/groups/:groupId/place", requireAuth, (req, res, next) => {
    try {
      const body = z
        .object({
          confirmation_id: z.string().min(5).max(64),
          reconfirmed_high_value: z.boolean().optional(),
        })
        .parse(req.body ?? {});
      const order = groups.placeGroupOrder(req.user!, req.params.groupId, body.confirmation_id, {
        reconfirmed_high_value: body.reconfirmed_high_value,
      });
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  // ---- B4: Time-of-Day & Weather Contextual Recommendations ----
  app.get("/api/recommendations", requireAuth, async (req, res, next) => {
    try {
      const weather = await fetchWeatherForCity(req.user!.city, req.user!.lat, req.user!.lng);
      const plan = buildRecommendationPlan(weather);

      const dismissedRows = db
        .prepare(`SELECT suggestion_key FROM dismissed_suggestions WHERE user_id = ?`)
        .all(req.user!.id) as Array<{ suggestion_key: string }>;
      const dismissed = new Set(dismissedRows.map((d) => d.suggestion_key));

      const safeDishes = commerce.searchDishes(req.user!, {
        city: req.user!.city,
        max_price: req.user!.budget ?? undefined,
        open_only: true,
        limit: 80,
      });

      const scored = safeDishes
        .map((d: any) => {
          const nameLower = String(d.name).toLowerCase();
          let score = Number(d.rating) || 0;
          const matchedKw = plan.preferred_keywords.find((kw) => nameLower.includes(kw));
          if (matchedKw) score += 5;
          if (plan.preferred_cuisines.includes(String(d.restaurant_cuisine))) score += 2;
          return { ...d, _score: score, _matched: matchedKw ?? d.restaurant_cuisine };
        })
        .filter((d) => !dismissed.has(`${plan.time_slot}:${d.id}`))
        .sort((a, b) => b._score - a._score)
        .slice(0, 6)
        .map(({ _score, _matched, ...dish }) => ({
          ...dish,
          suggestion_key: `${plan.time_slot}:${dish.id}`,
          why:
            weather.condition === "rainy"
              ? `Great for rainy weather & ${plan.time_label.toLowerCase()} (${_matched})`
              : weather.condition === "cold"
              ? `Warm pick for chilly weather & ${plan.time_label.toLowerCase()} (${_matched})`
              : weather.condition === "hot"
              ? `Light, refreshing pick for warm weather (${_matched})`
              : `Popular ${plan.time_label.toLowerCase()} pick in ${req.user!.city} (${_matched})`,
        }));

      res.json({
        plan: {
          time_slot: plan.time_slot,
          time_label: plan.time_label,
          reason: plan.reason,
          weather: plan.weather,
        },
        recommendations: scored,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/recommendations/dismiss", requireAuth, (req, res, next) => {
    try {
      const body = z.object({ suggestion_key: z.string().min(2).max(100) }).parse(req.body ?? {});
      db.prepare(
        `INSERT OR REPLACE INTO dismissed_suggestions (user_id, suggestion_key, dismissed_at) VALUES (?, ?, ?)`
      ).run(req.user!.id, body.suggestion_key, new Date().toISOString());
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---- Centralized Safe Error Handler ----
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload.",
          details: err.flatten(),
        },
      });
      return;
    }
    console.error("Unhandled API error:", err);
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." },
    });
  });

  return { app, commerce, groups };
}
