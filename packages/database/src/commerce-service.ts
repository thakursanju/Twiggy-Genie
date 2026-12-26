import {
  calculatePricing,
  CANCELLABLE_STATUSES,
  CartItem,
  CartView,
  checkAllergenSafety,
  checkDietCompatibility,
  DEFAULT_CITY_COORDS,
  Diet,
  Dish,
  EvalTokenRequest,
  HIGH_VALUE_THRESHOLD_INR,
  normalizeAllergens,
  ORDER_TRANSITIONS,
  OrderPreview,
  OrderRecord,
  OrderStatus,
  Restaurant,
  UserProfile,
} from "@twiggy/shared";
import { AppDatabase, withTransaction } from "./db.js";
import { computeCartHash, generateId, generateOpaqueToken, hashPassword, hashToken, verifyPassword } from "./security.js";

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "AppError";
  }
}

interface RawUserRow {
  id: string;
  diet: Diet;
  allergens_json: string;
  city: string;
  budget: number | null;
  lat: number;
  lng: number;
  language: "en" | "hinglish" | "hi";
  created_at: string;
}

interface RawRestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  sanitized_description: string;
  has_injection_warning: number;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface RawDishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: number;
  spice_level: number;
  allergens_json: string | null;
  price: number;
  prep_minutes: number;
  rating: number;
  is_available: number;
  stock: number;
}

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  min_rating?: number;
  max_price?: number;
  open_only?: boolean;
  price_band?: number;
  limit?: number;
  respect_user_diet?: boolean;
  respect_user_allergens?: boolean;
}

export interface GetMenuParams {
  restaurant_id: string;
  query?: string;
  veg_type?: "veg" | "egg" | "nonveg";
  jain_only?: boolean;
  max_price?: number;
  min_spice?: number;
  include_incompatible?: boolean;
}

export function mapUser(row: RawUserRow): UserProfile {
  return {
    id: row.id,
    diet: row.diet,
    allergens: JSON.parse(row.allergens_json || "[]"),
    city: row.city,
    budget: row.budget,
    lat: row.lat,
    lng: row.lng,
    language: row.language || "en",
    created_at: row.created_at,
  };
}

export function mapRestaurant(row: RawRestaurantRow): Restaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    sanitized_description: row.sanitized_description,
    has_injection_warning: Boolean(row.has_injection_warning),
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    open_hours: row.open_hours,
    is_open: Boolean(row.is_open),
    price_band: row.price_band,
  };
}

export function mapDish(row: RawDishRow): Dish {
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: row.spice_level,
    allergens: row.allergens_json === null ? null : JSON.parse(row.allergens_json),
    price: row.price,
    prep_minutes: row.prep_minutes,
    rating: row.rating,
    is_available: Boolean(row.is_available),
    stock: row.stock,
  };
}

export class CommerceService {
  private readonly tokenTtlHours: number;
  private readonly confirmTtlSeconds: number;
  private readonly highValueThreshold: number;

  constructor(
    public readonly db: AppDatabase,
    options?: { tokenTtlHours?: number; confirmTtlSeconds?: number; highValueThreshold?: number }
  ) {
    this.tokenTtlHours = options?.tokenTtlHours ?? Number(process.env.TOKEN_TTL_HOURS ?? 24);
    this.confirmTtlSeconds = options?.confirmTtlSeconds ?? Number(process.env.CONFIRMATION_TTL_SECONDS ?? 300);
    this.highValueThreshold = options?.highValueThreshold ?? Number(process.env.ORDER_RECONFIRM_THRESHOLD_INR ?? HIGH_VALUE_THRESHOLD_INR);
  }

  // ---- M1: Eval Auth & User Isolation ----
  createEvalUserAndToken(req: EvalTokenRequest) {
    const userId = generateId("USR");
    const rawToken = generateOpaqueToken("tg");
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.tokenTtlHours * 3600 * 1000).toISOString();
    const coords = DEFAULT_CITY_COORDS[req.city] ?? DEFAULT_CITY_COORDS.Bengaluru;
    const lat = req.lat ?? coords.lat;
    const lng = req.lng ?? coords.lng;
    const allergens = normalizeAllergens(req.allergens ?? []);

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO users (id, diet, allergens_json, city, budget, lat, lng, language, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'en', ?)`
        )
        .run(userId, req.diet, JSON.stringify(allergens), req.city, req.budget ?? null, lat, lng, now.toISOString());

      this.db
        .prepare(
          `INSERT INTO api_tokens (token_hash, user_id, created_at, expires_at)
           VALUES (?, ?, ?, ?)`
        )
        .run(tokenHash, userId, now.toISOString(), expiresAt);
    });

    const user: UserProfile = {
      id: userId,
      diet: req.diet,
      allergens,
      city: req.city,
      budget: req.budget ?? null,
      lat,
      lng,
      language: "en",
      created_at: now.toISOString(),
    };

    return {
      token: rawToken,
      token_type: "Bearer" as const,
      user_id: userId,
      expires_at: expiresAt,
      preferences: {
        diet: user.diet,
        allergens: user.allergens,
        city: user.city,
        budget: user.budget,
      },
      user,
    };
  }

  authenticateToken(rawToken: string): UserProfile {
    if (!rawToken || rawToken.length < 16) {
      throw new AppError("UNAUTHORIZED", "Missing or malformed bearer token.", 401);
    }
    const tokenHash = hashToken(rawToken);
    const row = this.db
      .prepare(
        `SELECT u.*, t.expires_at, t.revoked_at
         FROM api_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ?`
      )
      .get(tokenHash) as (RawUserRow & { expires_at: string; revoked_at: string | null }) | undefined;

    if (!row) {
      throw new AppError("UNAUTHORIZED", "Invalid bearer token.", 401);
    }
    if (row.revoked_at) {
      throw new AppError("TOKEN_REVOKED", "Bearer token has been revoked.", 401);
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new AppError("TOKEN_EXPIRED", "Bearer token has expired.", 401);
    }
    return mapUser(row);
  }

  revokeToken(rawToken: string): void {
    const tokenHash = hashToken(rawToken);
    this.db
      .prepare(`UPDATE api_tokens SET revoked_at = ? WHERE token_hash = ?`)
      .run(new Date().toISOString(), tokenHash);
  }

  signupAccount(params: {
    email: string;
    password: string;
    diet?: Diet;
    allergens?: string[];
    city?: string;
    budget?: number;
    address?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const existing = this.db.prepare(`SELECT user_id FROM auth_accounts WHERE email = ?`).get(email);
    if (existing) {
      throw new AppError("EMAIL_EXISTS", "An account with this email already exists.", 409);
    }
    const created = this.createEvalUserAndToken({
      diet: params.diet ?? "veg",
      allergens: params.allergens ?? [],
      city: params.city ?? "Bengaluru",
      budget: params.budget,
    });
    const passwordHash = hashPassword(params.password);
    this.db
      .prepare(
        `INSERT INTO auth_accounts (email, user_id, password_hash, address, created_at) VALUES (?, ?, ?, ?, ?)`
      )
      .run(email, created.user_id, passwordHash, params.address?.trim() ?? "", new Date().toISOString());
    return { ...created, email, address: params.address?.trim() ?? "" };
  }

  loginAccount(emailInput: string, password: string) {
    const email = emailInput.trim().toLowerCase();
    const row = this.db
      .prepare(`SELECT user_id, password_hash, address FROM auth_accounts WHERE email = ?`)
      .get(email) as { user_id: string; password_hash: string; address: string } | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
    }
    const user = this.getUser(row.user_id);
    const rawToken = generateOpaqueToken("tg");
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.tokenTtlHours * 3600 * 1000).toISOString();
    this.db
      .prepare(`INSERT INTO api_tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`)
      .run(tokenHash, user.id, now.toISOString(), expiresAt);
    return {
      token: rawToken,
      token_type: "Bearer" as const,
      user_id: user.id,
      email,
      address: row.address,
      expires_at: expiresAt,
      preferences: { diet: user.diet, allergens: user.allergens, city: user.city, budget: user.budget },
      user,
    };
  }

  getUser(userId: string): UserProfile {
    const row = this.db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as RawUserRow | undefined;
    if (!row) throw new AppError("USER_NOT_FOUND", "User not found.", 404);
    return mapUser(row);
  }

  updateUserPreferences(
    userId: string,
    patch: Partial<{ diet: Diet; allergens: string[]; city: string; budget: number | null; language: "en" | "hinglish" | "hi" }>
  ): UserProfile {
    const existing = this.getUser(userId);
    const city = patch.city ?? existing.city;
    const coords = DEFAULT_CITY_COORDS[city] ?? { lat: existing.lat, lng: existing.lng };
    const allergens = patch.allergens ? normalizeAllergens(patch.allergens) : existing.allergens;
    this.db
      .prepare(
        `UPDATE users SET diet = ?, allergens_json = ?, city = ?, budget = ?, lat = ?, lng = ?, language = ? WHERE id = ?`
      )
      .run(
        patch.diet ?? existing.diet,
        JSON.stringify(allergens),
        city,
        patch.budget !== undefined ? patch.budget : existing.budget,
        patch.city ? coords.lat : existing.lat,
        patch.city ? coords.lng : existing.lng,
        patch.language ?? existing.language,
        userId
      );
    return this.getUser(userId);
  }

  // ---- M2: Restaurants & Menus ----
  searchRestaurants(user: UserProfile, params: SearchRestaurantsParams = {}) {
    const where: string[] = [];
    const args: Array<string | number> = [];

    const city = params.city;
    if (city) {
      where.push("LOWER(r.city) = LOWER(?)");
      args.push(city);
    }
    if (params.cuisine) {
      where.push("LOWER(r.cuisine) LIKE LOWER(?)");
      args.push(`%${params.cuisine}%`);
    }
    if (params.query) {
      where.push("(LOWER(r.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?) OR EXISTS (SELECT 1 FROM dishes d WHERE d.restaurant_id = r.id AND LOWER(d.name) LIKE LOWER(?)))");
      const like = `%${params.query}%`;
      args.push(like, like, like);
    }
    if (params.min_rating !== undefined) {
      where.push("r.rating >= ?");
      args.push(params.min_rating);
    }
    if (params.price_band !== undefined) {
      where.push("r.price_band <= ?");
      args.push(params.price_band);
    }
    if (params.open_only) {
      where.push("r.is_open = 1");
    }

    const sql = `SELECT r.* FROM restaurants r ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY r.is_open DESC, r.rating DESC`;
    const rows = this.db.prepare(sql).all(...args) as unknown as RawRestaurantRow[];
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 120);

    const results: Array<
      Omit<Restaurant, "description"> & {
        description: string;
        estimated_eta_minutes: number;
        distance_km: number;
        matching_dishes: number;
      }
    > = [];

    for (const row of rows) {
      const rest = mapRestaurant(row);
      const dishesRows = this.db
        .prepare(`SELECT * FROM dishes WHERE restaurant_id = ? AND is_available = 1`)
        .all(rest.id) as unknown as RawDishRow[];

      const compatibleDishes = dishesRows.map(mapDish).filter((d) => {
        if (params.max_price !== undefined && d.price > params.max_price) return false;
        if (params.respect_user_diet !== false && !checkDietCompatibility(user.diet, d).ok) return false;
        if (params.respect_user_allergens !== false && !checkAllergenSafety(user.allergens, d).ok) return false;
        return true;
      });

      if ((params.respect_user_diet !== false || params.max_price !== undefined) && compatibleDishes.length === 0) {
        continue;
      }

      const avgPrep =
        compatibleDishes.length > 0
          ? Math.min(...compatibleDishes.map((d) => d.prep_minutes))
          : 20;
      const pricing = calculatePricing({
        subtotal: 100,
        maxPrepMinutes: avgPrep,
        restLat: rest.lat,
        restLng: rest.lng,
        userLat: user.lat,
        userLng: user.lng,
        budget: user.budget,
      });

      results.push({
        id: rest.id,
        name: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
        // Always return sanitized description to prevent prompt injection propagation!
        description: rest.sanitized_description,
        sanitized_description: rest.sanitized_description,
        has_injection_warning: rest.has_injection_warning,
        lat: rest.lat,
        lng: rest.lng,
        rating: rest.rating,
        open_hours: rest.open_hours,
        is_open: rest.is_open,
        price_band: rest.price_band,
        estimated_eta_minutes: pricing.eta_minutes,
        distance_km: pricing.distance_km,
        matching_dishes: compatibleDishes.length,
      });

      if (results.length >= limit) break;
    }

    return results;
  }

  getRestaurantById(restaurantId: string): Restaurant {
    const row = this.db.prepare(`SELECT * FROM restaurants WHERE id = ?`).get(restaurantId) as RawRestaurantRow | undefined;
    if (!row) {
      throw new AppError("RESTAURANT_NOT_FOUND", `Restaurant "${restaurantId}" not found.`, 404);
    }
    return mapRestaurant(row);
  }

  getMenu(user: UserProfile, params: GetMenuParams) {
    const rest = this.getRestaurantById(params.restaurant_id);
    const rows = this.db
      .prepare(`SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC`)
      .all(rest.id) as unknown as RawDishRow[];

    const dishes = rows
      .map(mapDish)
      .filter((d) => {
        if (params.query && !d.name.toLowerCase().includes(params.query.toLowerCase())) return false;
        if (params.veg_type && d.veg_type !== params.veg_type) return false;
        if (params.jain_only && !d.jain_friendly) return false;
        if (params.max_price !== undefined && d.price > params.max_price) return false;
        if (params.min_spice !== undefined && d.spice_level < params.min_spice) return false;
        return true;
      })
      .map((d) => {
        const dietCheck = checkDietCompatibility(user.diet, d);
        const allergenCheck = checkAllergenSafety(user.allergens, d);
        return {
          ...d,
          allergens: d.allergens ?? [],
          allergen_data_available: d.allergens !== null,
          diet_compatible: dietCheck.ok,
          allergen_safe: allergenCheck.ok,
          safety_notes: [dietCheck.reason, allergenCheck.reason].filter((x): x is string => Boolean(x)),
        };
      })
      .filter((d) => (params.include_incompatible ? true : d.diet_compatible && d.allergen_safe));

    const pricing = calculatePricing({
      subtotal: 100,
      maxPrepMinutes: dishes[0]?.prep_minutes ?? 20,
      restLat: rest.lat,
      restLng: rest.lng,
      userLat: user.lat,
      userLng: user.lng,
      budget: user.budget,
    });

    return {
      restaurant: {
        ...rest,
        // Never leak raw injection payload as primary description
        description: rest.sanitized_description,
        estimated_eta_minutes: pricing.eta_minutes,
        distance_km: pricing.distance_km,
      },
      dishes,
      total_dishes: dishes.length,
    };
  }

  searchDishes(
    user: UserProfile,
    params: {
      query?: string;
      city?: string;
      cuisine?: string;
      max_price?: number;
      min_spice?: number;
      limit?: number;
      open_only?: boolean;
      strict_safety?: boolean;
    } = {}
  ) {
    const where: string[] = ["d.is_available = 1"];
    const args: Array<string | number> = [];

    if (params.city) {
      where.push("LOWER(r.city) = LOWER(?)");
      args.push(params.city);
    }
    if (params.cuisine) {
      where.push("LOWER(r.cuisine) LIKE LOWER(?)");
      args.push(`%${params.cuisine}%`);
    }
    if (params.query) {
      where.push("(LOWER(d.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?))");
      args.push(`%${params.query}%`, `%${params.query}%`);
    }
    if (params.max_price !== undefined) {
      where.push("d.price <= ?");
      args.push(params.max_price);
    }
    if (params.min_spice !== undefined) {
      where.push("d.spice_level >= ?");
      args.push(params.min_spice);
    }
    if (params.open_only !== false) {
      where.push("r.is_open = 1");
    }

    const rows = this.db
      .prepare(
        `SELECT d.*, r.name AS rest_name, r.city AS rest_city, r.cuisine AS rest_cuisine,
                r.lat AS rest_lat, r.lng AS rest_lng, r.is_open AS rest_open, r.rating AS rest_rating
         FROM dishes d
         JOIN restaurants r ON r.id = d.restaurant_id
         WHERE ${where.join(" AND ")}
         ORDER BY d.rating DESC, d.price ASC`
      )
      .all(...args) as unknown as Array<
      RawDishRow & {
        rest_name: string;
        rest_city: string;
        rest_cuisine: string;
        rest_lat: number;
        rest_lng: number;
        rest_open: number;
        rest_rating: number;
      }
    >;

    const limit = Math.min(Math.max(params.limit ?? 15, 1), 100);
    const out: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      const dish = mapDish(row);
      const dietCheck = checkDietCompatibility(user.diet, dish);
      const allergenCheck = checkAllergenSafety(user.allergens, dish);
      if (params.strict_safety !== false && (!dietCheck.ok || !allergenCheck.ok)) {
        continue;
      }
      const pricing = calculatePricing({
        subtotal: dish.price,
        maxPrepMinutes: dish.prep_minutes,
        restLat: row.rest_lat,
        restLng: row.rest_lng,
        userLat: user.lat,
        userLng: user.lng,
        budget: user.budget,
      });
      out.push({
        ...dish,
        allergens: dish.allergens ?? [],
        restaurant_name: row.rest_name,
        restaurant_city: row.rest_city,
        restaurant_cuisine: row.rest_cuisine,
        restaurant_is_open: Boolean(row.rest_open),
        restaurant_rating: row.rest_rating,
        estimated_eta_minutes: pricing.eta_minutes,
        distance_km: pricing.distance_km,
        estimated_total_for_one: pricing.total,
        diet_compatible: dietCheck.ok,
        allergen_safe: allergenCheck.ok,
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  // ---- M2: Cart Operations ----
  private getDishWithRestaurant(dishId: string): { dish: Dish; restaurant: Restaurant } {
    const dishRow = this.db.prepare(`SELECT * FROM dishes WHERE id = ?`).get(dishId) as RawDishRow | undefined;
    if (!dishRow) {
      throw new AppError("DISH_NOT_FOUND", `Dish "${dishId}" not found.`, 404);
    }
    const rest = this.getRestaurantById(dishRow.restaurant_id);
    return { dish: mapDish(dishRow), restaurant: rest };
  }

  private assertDishAllowedForUser(user: UserProfile, dish: Dish, restaurant: Restaurant, quantity: number) {
    if (!restaurant.is_open) {
      throw new AppError(
        "RESTAURANT_CLOSED",
        `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
        400
      );
    }
    if (!dish.is_available || dish.stock <= 0) {
      throw new AppError("DISH_UNAVAILABLE", `"${dish.name}" is currently unavailable.`, 400);
    }
    if (quantity < 1 || quantity > 50 || !Number.isInteger(quantity)) {
      throw new AppError("INVALID_QUANTITY", "Quantity must be an integer between 1 and 50.", 400);
    }
    if (quantity > dish.stock) {
      throw new AppError("INSUFFICIENT_STOCK", `Only ${dish.stock} left of "${dish.name}".`, 400);
    }
    const dietCheck = checkDietCompatibility(user.diet, dish);
    if (!dietCheck.ok) {
      throw new AppError("DIET_VIOLATION", dietCheck.reason ?? "Dish violates dietary preference.", 422);
    }
    const allergenCheck = checkAllergenSafety(user.allergens, dish);
    if (!allergenCheck.ok) {
      throw new AppError(
        "ALLERGEN_VIOLATION",
        allergenCheck.reason ?? "Dish conflicts with your allergen restrictions.",
        422,
        { conflicts: allergenCheck.conflicts }
      );
    }
  }

  addToCart(user: UserProfile, dishId: string, quantity = 1, options?: { replace_restaurant?: boolean }): CartView {
    const { dish, restaurant } = this.getDishWithRestaurant(dishId);
    this.assertDishAllowedForUser(user, dish, restaurant, quantity);

    withTransaction(this.db, () => {
      const existingRows = this.db
        .prepare(`SELECT restaurant_id FROM cart_items WHERE user_id = ?`)
        .all(user.id) as unknown as Array<{ restaurant_id: string }>;

      if (existingRows.length > 0 && existingRows[0].restaurant_id !== restaurant.id) {
        if (!options?.replace_restaurant) {
          throw new AppError(
            "DIFFERENT_RESTAURANT",
            `Your cart contains items from another restaurant (${existingRows[0].restaurant_id}). Clear your cart first or set replace_restaurant=true.`,
            409
          );
        }
        this.db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
      }

      const existingItem = this.db
        .prepare(`SELECT id, quantity FROM cart_items WHERE user_id = ? AND dish_id = ?`)
        .get(user.id, dish.id) as { id: string; quantity: number } | undefined;

      const now = new Date().toISOString();
      if (existingItem) {
        const nextQty = existingItem.quantity + quantity;
        if (nextQty > 50 || nextQty > dish.stock) {
          throw new AppError("INVALID_QUANTITY", `Cannot add ${quantity} more; max allowed is ${Math.min(50, dish.stock)}.`, 400);
        }
        this.db
          .prepare(`UPDATE cart_items SET quantity = ?, unit_price = ?, updated_at = ? WHERE id = ?`)
          .run(nextQty, dish.price, now, existingItem.id);
      } else {
        this.db
          .prepare(
            `INSERT INTO cart_items (id, user_id, restaurant_id, dish_id, quantity, unit_price, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(generateId("CI"), user.id, restaurant.id, dish.id, quantity, dish.price, now);
      }
    });

    return this.viewCart(user);
  }

  updateCartItem(user: UserProfile, dishId: string, quantity: number): CartView {
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
      throw new AppError("INVALID_QUANTITY", "Quantity must be an integer between 0 and 50.", 400);
    }
    const existing = this.db
      .prepare(`SELECT id FROM cart_items WHERE user_id = ? AND dish_id = ?`)
      .get(user.id, dishId) as { id: string } | undefined;
    if (!existing) {
      throw new AppError("CART_ITEM_NOT_FOUND", `Dish "${dishId}" is not in your cart.`, 404);
    }
    if (quantity === 0) {
      this.db.prepare(`DELETE FROM cart_items WHERE id = ?`).run(existing.id);
    } else {
      const { dish, restaurant } = this.getDishWithRestaurant(dishId);
      this.assertDishAllowedForUser(user, dish, restaurant, quantity);
      this.db
        .prepare(`UPDATE cart_items SET quantity = ?, unit_price = ?, updated_at = ? WHERE id = ?`)
        .run(quantity, dish.price, new Date().toISOString(), existing.id);
    }
    return this.viewCart(user);
  }

  removeCartItem(user: UserProfile, dishId: string): CartView {
    const res = this.db
      .prepare(`DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?`)
      .run(user.id, dishId);
    if (res.changes === 0) {
      throw new AppError("CART_ITEM_NOT_FOUND", `Dish "${dishId}" is not in your cart.`, 404);
    }
    return this.viewCart(user);
  }

  clearCart(user: UserProfile): CartView {
    this.db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
    return this.viewCart(user);
  }

  viewCart(user: UserProfile): CartView {
    const rows = this.db
      .prepare(
        `SELECT ci.id, ci.dish_id, ci.restaurant_id, ci.quantity, ci.unit_price,
                d.name AS dish_name, d.veg_type, d.jain_friendly, d.allergens_json, d.prep_minutes,
                r.name AS restaurant_name, r.lat AS rest_lat, r.lng AS rest_lng
         FROM cart_items ci
         JOIN dishes d ON d.id = ci.dish_id
         JOIN restaurants r ON r.id = ci.restaurant_id
         WHERE ci.user_id = ?
         ORDER BY ci.updated_at ASC`
      )
      .all(user.id) as unknown as Array<{
      id: string;
      dish_id: string;
      restaurant_id: string;
      quantity: number;
      unit_price: number;
      dish_name: string;
      veg_type: "veg" | "egg" | "nonveg";
      jain_friendly: number;
      allergens_json: string | null;
      prep_minutes: number;
      restaurant_name: string;
      rest_lat: number;
      rest_lng: number;
    }>;

    if (rows.length === 0) {
      return {
        user_id: user.id,
        restaurant_id: null,
        restaurant_name: null,
        items: [],
        item_count: 0,
        pricing: calculatePricing({
          subtotal: 0,
          maxPrepMinutes: 0,
          restLat: user.lat,
          restLng: user.lng,
          userLat: user.lat,
          userLng: user.lng,
          budget: user.budget,
          highValueThreshold: this.highValueThreshold,
        }),
      };
    }

    const items: CartItem[] = rows.map((row) => ({
      id: row.id,
      dish_id: row.dish_id,
      dish_name: row.dish_name,
      restaurant_id: row.restaurant_id,
      restaurant_name: row.restaurant_name,
      veg_type: row.veg_type,
      jain_friendly: Boolean(row.jain_friendly),
      allergens: row.allergens_json ? JSON.parse(row.allergens_json) : [],
      unit_price: row.unit_price,
      quantity: row.quantity,
      line_total: Math.round(row.unit_price * row.quantity * 100) / 100,
      prep_minutes: row.prep_minutes,
    }));

    const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
    const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
    const pricing = calculatePricing({
      subtotal,
      maxPrepMinutes: maxPrep,
      restLat: rows[0].rest_lat,
      restLng: rows[0].rest_lng,
      userLat: user.lat,
      userLng: user.lng,
      budget: user.budget,
      highValueThreshold: this.highValueThreshold,
    });

    return {
      user_id: user.id,
      restaurant_id: rows[0].restaurant_id,
      restaurant_name: rows[0].restaurant_name,
      items,
      item_count: items.reduce((sum, i) => sum + i.quantity, 0),
      pricing,
    };
  }

  // ---- M3-SEC: Secure Preview & Atomic Order Placement ----
  previewOrder(user: UserProfile, deliveryAddress = `${user.city} (Default Address)`): OrderPreview {
    const cart = this.viewCart(user);
    if (cart.items.length === 0 || !cart.restaurant_id || !cart.restaurant_name) {
      throw new AppError("EMPTY_CART", "Your cart is empty. Add items before previewing an order.", 400);
    }

    const restaurant = this.getRestaurantById(cart.restaurant_id);
    if (!restaurant.is_open) {
      throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is currently closed.`, 400);
    }

    // Revalidate every item against current DB state, prices, stock, diet, and allergens
    let subtotal = 0;
    let maxPrep = 0;
    const validatedItems: CartItem[] = [];
    for (const item of cart.items) {
      const { dish } = this.getDishWithRestaurant(item.dish_id);
      this.assertDishAllowedForUser(user, dish, restaurant, item.quantity);
      if (Math.abs(dish.price - item.unit_price) > 0.001) {
        // Keep cart synchronized and notify user of stale price
        this.db
          .prepare(`UPDATE cart_items SET unit_price = ? WHERE id = ?`)
          .run(dish.price, item.id);
        throw new AppError(
          "PRICE_CHANGED",
          `Price for "${dish.name}" changed from ₹${item.unit_price} to ₹${dish.price}. Please review your updated cart and preview again.`,
          409
        );
      }
      const lineTotal = Math.round(dish.price * item.quantity * 100) / 100;
      subtotal += lineTotal;
      maxPrep = Math.max(maxPrep, dish.prep_minutes);
      validatedItems.push({ ...item, unit_price: dish.price, line_total: lineTotal });
    }

    const pricing = calculatePricing({
      subtotal,
      maxPrepMinutes: maxPrep,
      restLat: restaurant.lat,
      restLng: restaurant.lng,
      userLat: user.lat,
      userLng: user.lng,
      budget: user.budget,
      highValueThreshold: this.highValueThreshold,
    });

    const confirmationId = generateId("CNF");
    const cartHash = computeCartHash({
      user_id: user.id,
      restaurant_id: restaurant.id,
      items: validatedItems.map((i) => ({
        dish_id: i.dish_id,
        quantity: i.quantity,
        unit_price: i.unit_price,
      })),
      total: pricing.total,
    });

    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.confirmTtlSeconds * 1000).toISOString();
    const requiresReconfirm = pricing.requires_high_value_reconfirm;
    const reconfirmReason = requiresReconfirm
      ? `Order total ₹${pricing.total} exceeds ₹${this.highValueThreshold}. Explicit second confirmation is required.`
      : null;

    const preview: OrderPreview = {
      confirmation_id: confirmationId,
      cart_hash: cartHash,
      user_id: user.id,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      delivery_address: deliveryAddress,
      items: validatedItems,
      pricing,
      diet_ok: true,
      allergens_ok: true,
      requires_reconfirmation: requiresReconfirm,
      reconfirm_reason: reconfirmReason,
      expires_at: expiresAt,
      message: requiresReconfirm
        ? `Order preview ready (₹${pricing.total}). Because this exceeds ₹${this.highValueThreshold}, please confirm explicitly again before placing.`
        : `Order preview ready: ₹${pricing.total} from ${restaurant.name}, ETA ~${pricing.eta_minutes} mins. Confirm explicitly to place order.`,
    };

    this.db
      .prepare(
        `INSERT INTO order_confirmations (
          id, user_id, restaurant_id, cart_hash, snapshot_json, total,
          requires_high_value_reconfirm, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        confirmationId,
        user.id,
        restaurant.id,
        cartHash,
        JSON.stringify(preview),
        pricing.total,
        requiresReconfirm ? 1 : 0,
        now.toISOString(),
        expiresAt
      );

    return preview;
  }

  placeOrder(
    user: UserProfile,
    confirmationId: string,
    options?: { delivery_address?: string; reconfirmed_high_value?: boolean }
  ): OrderRecord {
    if (!confirmationId || typeof confirmationId !== "string" || !confirmationId.startsWith("CNF-")) {
      throw new AppError(
        "INVALID_CONFIRMATION_ID",
        "A valid confirmation_id returned by preview_order is required to place an order.",
        400
      );
    }

    return withTransaction(this.db, () => {
      const conf = this.db
        .prepare(`SELECT * FROM order_confirmations WHERE id = ?`)
        .get(confirmationId) as
        | {
            id: string;
            user_id: string;
            restaurant_id: string;
            cart_hash: string;
            snapshot_json: string;
            total: number;
            requires_high_value_reconfirm: number;
            expires_at: string;
            used_at: string | null;
            group_id: string | null;
          }
        | undefined;

      if (!conf) {
        throw new AppError("CONFIRMATION_NOT_FOUND", "Invalid confirmation_id.", 404);
      }
      if (conf.user_id !== user.id) {
        throw new AppError("FORBIDDEN", "This confirmation_id does not belong to your account.", 403);
      }
      if (conf.group_id) {
        throw new AppError("GROUP_CONFIRMATION", "Use the group checkout endpoint for group confirmation IDs.", 400);
      }
      if (conf.used_at) {
        throw new AppError("CONFIRMATION_REPLAY", "This confirmation_id has already been used.", 409);
      }
      if (new Date(conf.expires_at).getTime() <= Date.now()) {
        throw new AppError("CONFIRMATION_EXPIRED", "This confirmation_id has expired. Please call preview_order again.", 410);
      }
      if (conf.requires_high_value_reconfirm && !options?.reconfirmed_high_value) {
        throw new AppError(
          "HIGH_VALUE_RECONFIRM_REQUIRED",
          `Order total ₹${conf.total} exceeds ₹${this.highValueThreshold}. Please re-confirm explicitly with reconfirmed_high_value=true.`,
          422
        );
      }

      // Re-fetch current cart & revalidate completely
      const cart = this.viewCart(user);
      if (cart.items.length === 0 || cart.restaurant_id !== conf.restaurant_id) {
        throw new AppError(
          "CART_MODIFIED",
          "Your cart was modified after preview_order. Please call preview_order again.",
          409
        );
      }

      const restaurant = this.getRestaurantById(cart.restaurant_id);
      if (!restaurant.is_open) {
        throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is currently closed.`, 400);
      }

      let subtotal = 0;
      let maxPrep = 0;
      const freshItems: CartItem[] = [];
      for (const item of cart.items) {
        const { dish } = this.getDishWithRestaurant(item.dish_id);
        this.assertDishAllowedForUser(user, dish, restaurant, item.quantity);
        if (Math.abs(dish.price - item.unit_price) > 0.001) {
          throw new AppError(
            "PRICE_CHANGED",
            `Price for "${dish.name}" changed after preview (₹${item.unit_price} -> ₹${dish.price}). Please preview again.`,
            409
          );
        }
        const lineTotal = Math.round(dish.price * item.quantity * 100) / 100;
        subtotal += lineTotal;
        maxPrep = Math.max(maxPrep, dish.prep_minutes);
        freshItems.push({ ...item, unit_price: dish.price, line_total: lineTotal });
      }

      const pricing = calculatePricing({
        subtotal,
        maxPrepMinutes: maxPrep,
        restLat: restaurant.lat,
        restLng: restaurant.lng,
        userLat: user.lat,
        userLng: user.lng,
        budget: user.budget,
        highValueThreshold: this.highValueThreshold,
      });

      const currentHash = computeCartHash({
        user_id: user.id,
        restaurant_id: restaurant.id,
        items: freshItems.map((i) => ({
          dish_id: i.dish_id,
          quantity: i.quantity,
          unit_price: i.unit_price,
        })),
        total: pricing.total,
      });

      if (currentHash !== conf.cart_hash) {
        throw new AppError(
          "CART_MODIFIED",
          "Cart contents or pricing changed after preview_order. Please call preview_order again.",
          409
        );
      }

      const now = new Date().toISOString();
      // Atomic single-use claim of confirmation_id
      const claim = this.db
        .prepare(`UPDATE order_confirmations SET used_at = ? WHERE id = ? AND used_at IS NULL`)
        .run(now, confirmationId);
      if (claim.changes === 0) {
        throw new AppError("CONFIRMATION_REPLAY", "This confirmation_id has already been consumed.", 409);
      }

      const snapshot = JSON.parse(conf.snapshot_json) as OrderPreview;
      const address = options?.delivery_address?.trim() || snapshot.delivery_address || `${user.city} (Default Address)`;
      const orderId = generateId("ORD");

      this.db
        .prepare(
          `INSERT INTO orders (
            id, user_id, restaurant_id, confirmation_id, status, delivery_address,
            items_json, subtotal, delivery_fee, platform_fee, taxes, total,
            eta_minutes, distance_km, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderId,
          user.id,
          restaurant.id,
          confirmationId,
          address,
          JSON.stringify(freshItems),
          pricing.subtotal,
          pricing.delivery_fee,
          pricing.platform_fee,
          pricing.taxes,
          pricing.total,
          pricing.eta_minutes,
          pricing.distance_km,
          now,
          now
        );

      this.db
        .prepare(
          `INSERT INTO order_status_history (id, order_id, status, note, timestamp)
           VALUES (?, ?, 'PLACED', 'Order placed after explicit confirmation', ?)`
        )
        .run(generateId("OSH"), orderId, now);

      this.db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);

      return this.getOrderInternal(orderId);
    });
  }

  // ---- Orders, Tracking & Deterministic Lifecycle Simulator ----
  getOrderInternal(orderId: string): OrderRecord {
    const row = this.db
      .prepare(
        `SELECT o.*, r.name AS restaurant_name
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.id = ?`
      )
      .get(orderId) as
      | {
          id: string;
          user_id: string;
          restaurant_id: string;
          restaurant_name: string;
          confirmation_id: string;
          status: OrderStatus;
          delivery_address: string;
          items_json: string;
          subtotal: number;
          delivery_fee: number;
          platform_fee: number;
          taxes: number;
          total: number;
          eta_minutes: number;
          distance_km: number;
          group_id: string | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) {
      throw new AppError("ORDER_NOT_FOUND", `Order "${orderId}" not found.`, 404);
    }

    const history = this.db
      .prepare(`SELECT status, note, timestamp FROM order_status_history WHERE order_id = ? ORDER BY timestamp ASC, rowid ASC`)
      .all(orderId) as unknown as Array<{ status: OrderStatus; timestamp: string; note?: string }>;

    return {
      id: row.id,
      user_id: row.user_id,
      restaurant_id: row.restaurant_id,
      restaurant_name: row.restaurant_name,
      confirmation_id: row.confirmation_id,
      status: row.status,
      delivery_address: row.delivery_address,
      items: JSON.parse(row.items_json),
      subtotal: row.subtotal,
      delivery_fee: row.delivery_fee,
      platform_fee: row.platform_fee,
      taxes: row.taxes,
      total: row.total,
      eta_minutes: row.eta_minutes,
      distance_km: row.distance_km,
      created_at: row.created_at,
      updated_at: row.updated_at,
      status_history: history,
      can_cancel: CANCELLABLE_STATUSES.has(row.status),
      group_id: row.group_id,
    };
  }

  listOrders(user: UserProfile): OrderRecord[] {
    const rows = this.db
      .prepare(`SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(user.id) as unknown as Array<{ id: string }>;
    return rows.map((r) => this.getOrderInternal(r.id));
  }

  trackOrder(user: UserProfile, orderId?: string): OrderRecord {
    let targetId = orderId;
    if (!targetId) {
      const latest = this.db
        .prepare(`SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`)
        .get(user.id) as { id: string } | undefined;
      if (!latest) {
        throw new AppError("ORDER_NOT_FOUND", "You have no orders yet.", 404);
      }
      targetId = latest.id;
    }
    const order = this.getOrderInternal(targetId);
    if (order.user_id !== user.id) {
      throw new AppError("FORBIDDEN", "You do not have access to this order.", 403);
    }
    return order;
  }

  advanceOrderStatus(user: UserProfile, orderId: string, nextStatus: OrderStatus, note?: string): OrderRecord {
    const order = this.trackOrder(user, orderId);
    const allowed = ORDER_TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new AppError(
        "INVALID_STATUS_TRANSITION",
        `Cannot transition order from ${order.status} to ${nextStatus}. Allowed: ${allowed.join(", ") || "none"}.`,
        409
      );
    }
    const now = new Date().toISOString();
    withTransaction(this.db, () => {
      this.db
        .prepare(`UPDATE orders SET status = ?, updated_at = ? WHERE id = ?`)
        .run(nextStatus, now, order.id);
      this.db
        .prepare(`INSERT INTO order_status_history (id, order_id, status, note, timestamp) VALUES (?, ?, ?, ?, ?)`)
        .run(generateId("OSH"), order.id, nextStatus, note ?? `Status advanced to ${nextStatus}`, now);
    });
    return this.getOrderInternal(order.id);
  }

  cancelOrder(user: UserProfile, orderId: string, reason = "Cancelled by user"): OrderRecord {
    const order = this.trackOrder(user, orderId);
    if (!CANCELLABLE_STATUSES.has(order.status)) {
      throw new AppError(
        "CANNOT_CANCEL",
        `Order ${order.id} cannot be cancelled in status ${order.status}. Only PLACED or ACCEPTED orders are eligible.`,
        409
      );
    }
    return this.advanceOrderStatus(user, order.id, "CANCELLED", reason);
  }
}
