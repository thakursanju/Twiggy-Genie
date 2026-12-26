import crypto from "node:crypto";

export function generateOpaqueToken(prefix = "tg"): string {
  return `${prefix}_${crypto.randomBytes(32).toString("hex")}`;
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const key = Buffer.from(keyHex, "hex");
  if (derived.length !== key.length) return false;
  return crypto.timingSafeEqual(derived, key);
}

export function computeCartHash(payload: {
  user_id: string;
  restaurant_id: string;
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>;
  total: number;
  group_id?: string | null;
}): string {
  const canonical = JSON.stringify({
    u: payload.user_id,
    r: payload.restaurant_id,
    g: payload.group_id ?? null,
    t: Math.round(payload.total * 100),
    i: [...payload.items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((item) => [item.dish_id, item.quantity, Math.round(item.unit_price * 100)]),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}
