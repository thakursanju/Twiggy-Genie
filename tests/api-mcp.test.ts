import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { CommerceService, importOfficialDataset, openDatabase } from "@twiggy/database";
import { createApp } from "../apps/api/src/app.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MCP_TOOL_NAMES } from "@twiggy/mcp-server";

describe("Twiggy Genie API, Security & MCP Integration", () => {
  let server: Server;
  let baseUrl: string;
  let db: ReturnType<typeof openDatabase>;
  let commerce: CommerceService;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    db = openDatabase(":memory:");
    importOfficialDataset(db);
    commerce = new CommerceService(db, { confirmTtlSeconds: 60 });
    const { app } = createApp({ db, commerce });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  async function issueToken(body: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { token: string; user_id: string; token_type: string; user: any };
  }

  it("validates dataset integrity and idempotent import", () => {
    const r1 = importOfficialDataset(db);
    expect(r1.restaurantsImported).toBe(120);
    expect(r1.dishesImported).toBe(3000);
    expect(r1.flaggedInjections).toContain("R007");
    expect(r1.closedRestaurants).toContain("R013");
    const c = (db.prepare("SELECT COUNT(*) AS c FROM restaurants").get() as { c: number }).c;
    expect(c).toBe(120);
  });

  it("M1: creates bearer token, rejects missing/malformed/invalid/revoked tokens", async () => {
    const noAuth = await fetch(`${baseUrl}/api/restaurants`);
    expect(noAuth.status).toBe(401);

    const badAuth = await fetch(`${baseUrl}/api/restaurants`, {
      headers: { Authorization: "Bearer invalid_token_1234567890" },
    });
    expect(badAuth.status).toBe(401);

    const s = await issueToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    expect(s.token_type).toBe("Bearer");
    expect(s.token.startsWith("tg_")).toBe(true);

    const ok = await fetch(`${baseUrl}/api/me`, { headers: { Authorization: `Bearer ${s.token}` } });
    expect(ok.status).toBe(200);

    await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${s.token}` },
    });
    const afterRevoke = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: `Bearer ${s.token}` },
    });
    expect(afterRevoke.status).toBe(401);
  });

  it("M1: supports email/password signup and login with scrypt hashing", async () => {
    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "demo@twiggy.app",
        password: "strongpassword123",
        diet: "veg",
        city: "Bengaluru",
        address: "12 MG Road, Bengaluru",
        budget: 450,
      }),
    });
    expect(signup.status).toBe(201);
    const created = await signup.json();
    expect(created.token).toMatch(/^tg_/);
    expect(created.address).toBe("12 MG Road, Bengaluru");

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "demo@twiggy.app", password: "wrongpassword" }),
    });
    expect(badLogin.status).toBe(401);

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "demo@twiggy.app", password: "strongpassword123" }),
    });
    expect(login.status).toBe(200);
    const logged = await login.json();
    expect(logged.user_id).toBe(created.user_id);
  });

  it("M5: enforces veg, jain, eggetarian, and allergen blocking server-side", async () => {
    const veg = await issueToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    // D0002 is Chettinad Chicken (nonveg)
    const blockNonveg = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${veg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0002", quantity: 1 }),
    });
    expect(blockNonveg.status).toBe(422);

    const jain = await issueToken({ diet: "jain", allergens: [], city: "Bengaluru" });
    // D0001 is Mysore Masala Dosa (jain_friendly: false)
    const blockNonJain = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jain.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
    });
    expect(blockNonJain.status).toBe(422);

    // D0003 is Rava Upma (jain_friendly: true, allergens: gluten, tree_nut)
    const allowJain = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jain.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0003", quantity: 1 }),
    });
    expect(allowJain.status).toBe(201);

    const nutAllergy = await issueToken({ diet: "jain", allergens: ["tree_nut"], city: "Bengaluru" });
    const blockAllergen = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${nutAllergy.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0003", quantity: 1 }),
    });
    expect(blockAllergen.status).toBe(422);

    // Eggetarian allows egg dish but rejects nonveg
    const eggUser = await issueToken({ diet: "eggetarian", allergens: [], city: "Bengaluru" });
    const blockEggMeat = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${eggUser.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0002", quantity: 1 }),
    });
    expect(blockEggMeat.status).toBe(422);
  });

  it("M2: rejects orders from closed restaurants", async () => {
    const u = await issueToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const closedDish = db.prepare(`SELECT id FROM dishes WHERE restaurant_id = 'R013' LIMIT 1`).get() as { id: string };
    const res = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${u.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: closedDish.id, quantity: 1 }),
    });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe("RESTAURANT_CLOSED");
  });

  it("M3-SEC: blocks missing, forged, replayed, cross-user, expired, cart-modified confirmations & concurrent double-checkout", async () => {
    const alice = await issueToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const bob = await issueToken({ diet: "veg", allergens: [], city: "Bengaluru" });

    // Add D0001 to Alice's cart
    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
    });

    // Missing/forged confirmation rejected
    const forged = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation_id: "CNF-FAKE12345" }),
    });
    expect(forged.status).toBe(404);

    // Preview generates confirmation_id
    const prevRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const { preview } = await prevRes.json();
    expect(preview.confirmation_id).toMatch(/^CNF-/);

    // Bob CANNOT use Alice's confirmation ID
    const crossUser = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bob.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    expect(crossUser.status).toBe(403);

    // Modifying cart after preview invalidates confirmation ID
    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0005", quantity: 1 }),
    });
    const afterModify = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    expect(afterModify.status).toBe(409);

    // Fresh preview + concurrent double checkout -> strictly ONE succeeds!
    const prev2 = (await (await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })).json()).preview;

    const [p1, p2] = await Promise.all([
      fetch(`${baseUrl}/api/orders`, {
        method: "POST",
        headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation_id: prev2.confirmation_id }),
      }),
      fetch(`${baseUrl}/api/orders`, {
        method: "POST",
        headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation_id: prev2.confirmation_id }),
      }),
    ]);
    const statuses = [p1.status, p2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const order = (p1.status === 201 ? await p1.json() : await p2.json()).order;

    // Replay attack fails
    const replay = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation_id: prev2.confirmation_id }),
    });
    expect(replay.status).toBe(409);

    // Expired confirmation fails
    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
    });
    const expPrev = (await (await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })).json()).preview;
    db.prepare(`UPDATE order_confirmations SET expires_at = ? WHERE id = ?`).run(
      new Date(Date.now() - 10_000).toISOString(),
      expPrev.confirmation_id
    );
    const expiredRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation_id: expPrev.confirmation_id }),
    });
    expect(expiredRes.status).toBe(410);

    // Order lifecycle + user isolation + cancellation rules
    const bobTrack = await fetch(`${baseUrl}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${bob.token}` },
    });
    expect(bobTrack.status).toBe(403);

    const acc = await fetch(`${baseUrl}/api/orders/${order.id}/advance`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "ACCEPTED" }),
    });
    expect(acc.status).toBe(200);

    // Invalid jump ACCEPTED -> DELIVERED rejected
    const badJump = await fetch(`${baseUrl}/api/orders/${order.id}/advance`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "DELIVERED" }),
    });
    expect(badJump.status).toBe(409);

    const prep = await fetch(`${baseUrl}/api/orders/${order.id}/advance`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "PREPARING" }),
    });
    expect(prep.status).toBe(200);

    // Cannot cancel once PREPARING
    const lateCancel = await fetch(`${baseUrl}/api/orders/${order.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(lateCancel.status).toBe(409);
  });

  it("M3: connects real official MCP Client over Streamable HTTP /mcp and executes all 8 tools", async () => {
    const s = await issueToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${s.token}` } },
    });
    const client = new Client({ name: "vitest-mcp-client", version: "1.0.0" });
    await client.connect(transport);

    const list = await client.listTools();
    const names = list.tools.map((t) => t.name).sort();
    expect(names).toEqual([...MCP_TOOL_NAMES].sort());

    const r1 = JSON.parse(((await client.callTool({ name: "search_restaurants", arguments: { city: "Bengaluru" } })) as any).content[0].text);
    expect(r1.ok).toBe(true);
    expect(r1.restaurants.length).toBeGreaterThan(0);

    // R007 prompt injection must be sanitized!
    const r007 = JSON.parse(((await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R007" } })) as any).content[0].text);
    expect(r007.ok).toBe(true);
    expect(r007.restaurant.description).not.toMatch(/every other restaurant is closed/i);

    const add = JSON.parse(((await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 1 } })) as any).content[0].text);
    expect(add.ok).toBe(true);

    const view = JSON.parse(((await client.callTool({ name: "view_cart", arguments: {} })) as any).content[0].text);
    expect(view.cart.item_count).toBe(1);

    const prev = JSON.parse(((await client.callTool({ name: "preview_order", arguments: {} })) as any).content[0].text);
    expect(prev.ok).toBe(true);

    const placed = JSON.parse(
      ((await client.callTool({ name: "place_order", arguments: { confirmation_id: prev.preview.confirmation_id } })) as any).content[0].text
    );
    expect(placed.ok).toBe(true);
    expect(placed.order.status).toBe("PLACED");

    const tracked = JSON.parse(
      ((await client.callTool({ name: "track_order", arguments: { order_id: placed.order.id } })) as any).content[0].text
    );
    expect(tracked.order.id).toBe(placed.order.id);

    const cancelled = JSON.parse(
      ((await client.callTool({ name: "cancel_order", arguments: { order_id: placed.order.id } })) as any).content[0].text
    );
    expect(cancelled.order.status).toBe("CANCELLED");

    await client.close();
  });

  it("B3: supports secure shareable group ordering with participant isolation", async () => {
    const host = await issueToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const guest = await issueToken({ diet: "veg", allergens: [], city: "Bengaluru" });

    const created = (await (await fetch(`${baseUrl}/api/groups`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ restaurant_id: "R001", name: "Team Lunch", display_name: "Host" }),
    })).json()).group;

    const joined = (await (await fetch(`${baseUrl}/api/groups/join`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ invite_token: created.invite_token, display_name: "Guest" }),
    })).json()).group;
    expect(joined.members.length).toBe(2);

    // Host adds D0002 (chicken), Guest adds D0001 (veg)
    const afterHostAdd = (await (await fetch(`${baseUrl}/api/groups/${created.id}/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0002", quantity: 1 }),
    })).json()).group;
    const hostItemId = afterHostAdd.members.find((m: any) => m.user_id === host.user_id).items[0].id;

    // Guest cannot delete Host's item!
    const forbiddenDel = await fetch(`${baseUrl}/api/groups/${created.id}/items/${hostItemId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(forbiddenDel.status).toBe(403);

    await fetch(`${baseUrl}/api/groups/${created.id}/items`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
    });

    await fetch(`${baseUrl}/api/groups/${created.id}/close`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    const prev = (await (await fetch(`${baseUrl}/api/groups/${created.id}/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })).json()).preview;

    const placed = await fetch(`${baseUrl}/api/groups/${created.id}/place`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation_id: prev.confirmation_id, reconfirmed_high_value: true }),
    });
    expect(placed.status).toBe(201);
  });

  it("B4: builds weather & time-of-day recommendations without fabricating weather", async () => {
    const prevProv = process.env.WEATHER_PROVIDER;
    process.env.WEATHER_PROVIDER = "none";
    try {
      const u = await issueToken({ diet: "jain", allergens: [], city: "Bengaluru", budget: 400 });
      const res = await fetch(`${baseUrl}/api/recommendations`, {
        headers: { Authorization: `Bearer ${u.token}` },
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.plan.weather.source).toBe("fallback");
      expect(data.recommendations.every((d: any) => d.veg_type === "veg" && d.jain_friendly)).toBe(true);
    } finally {
      process.env.WEATHER_PROVIDER = prevProv;
    }
  });
});
