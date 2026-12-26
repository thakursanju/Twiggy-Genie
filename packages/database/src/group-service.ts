import {
  calculatePricing,
  CartItem,
  checkAllergenSafety,
  checkDietCompatibility,
  HIGH_VALUE_THRESHOLD_INR,
  OrderPreview,
  OrderRecord,
  UserProfile,
} from "@twiggy/shared";
import { AppError, CommerceService } from "./commerce-service.js";
import { withTransaction } from "./db.js";
import { computeCartHash, generateId, generateOpaqueToken, hashToken } from "./security.js";

export interface GroupOrderView {
  id: string;
  name: string;
  invite_token: string;
  restaurant_id: string;
  restaurant_name: string;
  organizer_user_id: string;
  is_organizer: boolean;
  status: "OPEN" | "CLOSED" | "ORDERED" | "CANCELLED";
  expires_at: string;
  order_id: string | null;
  members: Array<{
    user_id: string;
    display_name: string;
    role: "ORGANIZER" | "MEMBER";
    active: boolean;
    subtotal: number;
    items: Array<{
      id: string;
      dish_id: string;
      dish_name: string;
      veg_type: "veg" | "egg" | "nonveg";
      quantity: number;
      unit_price: number;
      line_total: number;
      member_user_id: string;
      member_name: string;
    }>;
  }>;
  pricing: ReturnType<typeof calculatePricing>;
}

export class GroupOrderService {
  constructor(private readonly commerce: CommerceService) {}

  createGroup(
    organizer: UserProfile,
    params: { restaurant_id: string; name?: string; display_name?: string; ttl_minutes?: number }
  ): GroupOrderView {
    const rest = this.commerce.getRestaurantById(params.restaurant_id);
    if (!rest.is_open) {
      throw new AppError("RESTAURANT_CLOSED", `${rest.name} is currently closed and cannot start a group order.`, 400);
    }

    const groupId = generateId("GRP");
    const inviteToken = generateOpaqueToken("grp");
    const inviteHash = hashToken(inviteToken);
    const now = new Date();
    const ttl = Math.min(Math.max(params.ttl_minutes ?? 120, 10), 1440);
    const expiresAt = new Date(now.getTime() + ttl * 60 * 1000).toISOString();
    const name = params.name?.trim() || `${rest.name} Group Order`;

    withTransaction(this.commerce.db, () => {
      this.commerce.db
        .prepare(
          `INSERT INTO group_orders (
            id, invite_token_hash, invite_token_plain, organizer_user_id, restaurant_id, name, status, expires_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`
        )
        .run(groupId, inviteHash, inviteToken, organizer.id, rest.id, name, expiresAt, now.toISOString());

      this.commerce.db
        .prepare(
          `INSERT INTO group_members (id, group_id, user_id, display_name, role, joined_at)
           VALUES (?, ?, ?, ?, 'ORGANIZER', ?)`
        )
        .run(generateId("GM"), groupId, organizer.id, params.display_name?.trim() || "Organizer", now.toISOString());
    });

    return this.getGroupById(organizer, groupId);
  }

  private resolveGroupRowByToken(inviteToken: string) {
    const hash = hashToken(inviteToken);
    const row = this.commerce.db
      .prepare(`SELECT * FROM group_orders WHERE invite_token_hash = ?`)
      .get(hash) as
      | {
          id: string;
          invite_token_plain: string;
          organizer_user_id: string;
          restaurant_id: string;
          name: string;
          status: "OPEN" | "CLOSED" | "ORDERED" | "CANCELLED";
          expires_at: string;
          order_id: string | null;
        }
      | undefined;
    if (!row) throw new AppError("GROUP_NOT_FOUND", "Invalid group invite link.", 404);
    if (new Date(row.expires_at).getTime() <= Date.now() && row.status === "OPEN") {
      throw new AppError("GROUP_EXPIRED", "This group order link has expired.", 410);
    }
    return row;
  }

  joinByToken(user: UserProfile, inviteToken: string, displayName?: string): GroupOrderView {
    const row = this.resolveGroupRowByToken(inviteToken);
    const existing = this.commerce.db
      .prepare(`SELECT id FROM group_members WHERE group_id = ? AND user_id = ?`)
      .get(row.id, user.id) as { id: string } | undefined;

    if (existing) {
      this.commerce.db
        .prepare(`UPDATE group_members SET left_at = NULL, display_name = COALESCE(?, display_name) WHERE id = ?`)
        .run(displayName?.trim() || null, existing.id);
    } else {
      if (row.status !== "OPEN") {
        throw new AppError("GROUP_CLOSED", "This group order is no longer accepting new participants.", 409);
      }
      this.commerce.db
        .prepare(
          `INSERT INTO group_members (id, group_id, user_id, display_name, role, joined_at)
           VALUES (?, ?, ?, ?, 'MEMBER', ?)`
        )
        .run(generateId("GM"), row.id, user.id, displayName?.trim() || `Guest ${user.id.slice(-4)}`, new Date().toISOString());
    }

    return this.getGroupById(user, row.id);
  }

  private assertMember(groupId: string, userId: string): { role: "ORGANIZER" | "MEMBER" } {
    const m = this.commerce.db
      .prepare(`SELECT role, left_at FROM group_members WHERE group_id = ? AND user_id = ?`)
      .get(groupId, userId) as { role: "ORGANIZER" | "MEMBER"; left_at: string | null } | undefined;
    if (!m || m.left_at) {
      throw new AppError("FORBIDDEN", "You are not an active participant in this group order.", 403);
    }
    return { role: m.role };
  }

  getGroupById(user: UserProfile, groupId: string): GroupOrderView {
    this.assertMember(groupId, user.id);
    const g = this.commerce.db
      .prepare(
        `SELECT g.*, r.name AS restaurant_name, r.lat AS rest_lat, r.lng AS rest_lng
         FROM group_orders g
         JOIN restaurants r ON r.id = g.restaurant_id
         WHERE g.id = ?`
      )
      .get(groupId) as
      | {
          id: string;
          name: string;
          invite_token_plain: string;
          restaurant_id: string;
          restaurant_name: string;
          rest_lat: number;
          rest_lng: number;
          organizer_user_id: string;
          status: "OPEN" | "CLOSED" | "ORDERED" | "CANCELLED";
          expires_at: string;
          order_id: string | null;
        }
      | undefined;
    if (!g) throw new AppError("GROUP_NOT_FOUND", "Group order not found.", 404);

    const membersRaw = this.commerce.db
      .prepare(`SELECT user_id, display_name, role, left_at FROM group_members WHERE group_id = ? ORDER BY joined_at ASC`)
      .all(groupId) as unknown as Array<{
      user_id: string;
      display_name: string;
      role: "ORGANIZER" | "MEMBER";
      left_at: string | null;
    }>;

    const itemsRaw = this.commerce.db
      .prepare(
        `SELECT gi.id, gi.member_user_id, gi.dish_id, gi.quantity, gi.unit_price,
                d.name AS dish_name, d.veg_type, d.prep_minutes, gm.display_name AS member_name
         FROM group_items gi
         JOIN dishes d ON d.id = gi.dish_id
         JOIN group_members gm ON gm.group_id = gi.group_id AND gm.user_id = gi.member_user_id
         WHERE gi.group_id = ? AND gm.left_at IS NULL
         ORDER BY gi.updated_at ASC`
      )
      .all(groupId) as unknown as Array<{
      id: string;
      member_user_id: string;
      dish_id: string;
      quantity: number;
      unit_price: number;
      dish_name: string;
      veg_type: "veg" | "egg" | "nonveg";
      prep_minutes: number;
      member_name: string;
    }>;

    const members = membersRaw.map((m) => {
      const mItems = itemsRaw
        .filter((i) => i.member_user_id === m.user_id)
        .map((i) => ({
          id: i.id,
          dish_id: i.dish_id,
          dish_name: i.dish_name,
          veg_type: i.veg_type,
          quantity: i.quantity,
          unit_price: i.unit_price,
          line_total: Math.round(i.unit_price * i.quantity * 100) / 100,
          member_user_id: i.member_user_id,
          member_name: i.member_name,
        }));
      return {
        user_id: m.user_id,
        display_name: m.display_name,
        role: m.role,
        active: !m.left_at,
        subtotal: mItems.reduce((s, x) => s + x.line_total, 0),
        items: mItems,
      };
    });

    const totalSubtotal = members.reduce((s, m) => s + m.subtotal, 0);
    const maxPrep = itemsRaw.length ? Math.max(...itemsRaw.map((i) => i.prep_minutes)) : 0;
    const organizer = this.commerce.getUser(g.organizer_user_id);

    return {
      id: g.id,
      name: g.name,
      invite_token: g.invite_token_plain,
      restaurant_id: g.restaurant_id,
      restaurant_name: g.restaurant_name,
      organizer_user_id: g.organizer_user_id,
      is_organizer: user.id === g.organizer_user_id,
      status: g.status,
      expires_at: g.expires_at,
      order_id: g.order_id,
      members,
      pricing: calculatePricing({
        subtotal: totalSubtotal,
        maxPrepMinutes: maxPrep,
        restLat: g.rest_lat,
        restLng: g.rest_lng,
        userLat: organizer.lat,
        userLng: organizer.lng,
        budget: organizer.budget,
      }),
    };
  }

  addGroupItem(user: UserProfile, groupId: string, dishId: string, quantity = 1): GroupOrderView {
    this.assertMember(groupId, user.id);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      throw new AppError("INVALID_QUANTITY", "Quantity must be an integer between 1 and 50.", 400);
    }

    withTransaction(this.commerce.db, () => {
      const g = this.commerce.db
        .prepare(`SELECT restaurant_id, status, expires_at FROM group_orders WHERE id = ?`)
        .get(groupId) as { restaurant_id: string; status: string; expires_at: string } | undefined;
      if (!g) throw new AppError("GROUP_NOT_FOUND", "Group not found.", 404);
      if (g.status !== "OPEN") throw new AppError("GROUP_CLOSED", "Group cart is closed.", 409);
      if (new Date(g.expires_at).getTime() <= Date.now()) throw new AppError("GROUP_EXPIRED", "Group expired.", 410);

      const rest = this.commerce.getRestaurantById(g.restaurant_id);
      if (!rest.is_open) throw new AppError("RESTAURANT_CLOSED", `${rest.name} is closed.`, 400);

      const dishRow = this.commerce.db
        .prepare(`SELECT * FROM dishes WHERE id = ? AND restaurant_id = ?`)
        .get(dishId, g.restaurant_id) as
        | { id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: number; allergens_json: string | null; price: number; is_available: number; stock: number }
        | undefined;
      if (!dishRow) {
        throw new AppError("DISH_NOT_FOUND", `Dish "${dishId}" not found at this group's restaurant.`, 404);
      }
      if (!dishRow.is_available || dishRow.stock < quantity) {
        throw new AppError("DISH_UNAVAILABLE", `"${dishRow.name}" is unavailable.`, 400);
      }
      const dietCheck = checkDietCompatibility(user.diet, {
        name: dishRow.name,
        veg_type: dishRow.veg_type,
        jain_friendly: Boolean(dishRow.jain_friendly),
      });
      if (!dietCheck.ok) throw new AppError("DIET_VIOLATION", dietCheck.reason!, 422);

      const allergenCheck = checkAllergenSafety(user.allergens, {
        name: dishRow.name,
        veg_type: dishRow.veg_type,
        allergens: dishRow.allergens_json === null ? null : JSON.parse(dishRow.allergens_json),
      });
      if (!allergenCheck.ok) throw new AppError("ALLERGEN_VIOLATION", allergenCheck.reason!, 422);

      const existing = this.commerce.db
        .prepare(`SELECT id, quantity FROM group_items WHERE group_id = ? AND member_user_id = ? AND dish_id = ?`)
        .get(groupId, user.id, dishId) as { id: string; quantity: number } | undefined;
      const now = new Date().toISOString();
      if (existing) {
        this.commerce.db
          .prepare(`UPDATE group_items SET quantity = ?, unit_price = ?, updated_at = ? WHERE id = ?`)
          .run(existing.quantity + quantity, dishRow.price, now, existing.id);
      } else {
        this.commerce.db
          .prepare(
            `INSERT INTO group_items (id, group_id, member_user_id, dish_id, quantity, unit_price, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(generateId("GI"), groupId, user.id, dishId, quantity, dishRow.price, now);
      }
    });

    return this.getGroupById(user, groupId);
  }

  removeGroupItem(user: UserProfile, groupId: string, itemId: string): GroupOrderView {
    const member = this.assertMember(groupId, user.id);
    const item = this.commerce.db
      .prepare(`SELECT id, member_user_id FROM group_items WHERE id = ? AND group_id = ?`)
      .get(itemId, groupId) as { id: string; member_user_id: string } | undefined;
    if (!item) throw new AppError("ITEM_NOT_FOUND", "Group item not found.", 404);
    if (item.member_user_id !== user.id && member.role !== "ORGANIZER") {
      throw new AppError("FORBIDDEN", "You can only remove your own items.", 403);
    }
    this.commerce.db.prepare(`DELETE FROM group_items WHERE id = ?`).run(item.id);
    return this.getGroupById(user, groupId);
  }

  leaveGroup(user: UserProfile, groupId: string): { ok: true } {
    const member = this.assertMember(groupId, user.id);
    if (member.role === "ORGANIZER") {
      throw new AppError("ORGANIZER_CANNOT_LEAVE", "Organizer cannot leave; close the group instead.", 400);
    }
    withTransaction(this.commerce.db, () => {
      this.commerce.db
        .prepare(`UPDATE group_members SET left_at = ? WHERE group_id = ? AND user_id = ?`)
        .run(new Date().toISOString(), groupId, user.id);
      this.commerce.db
        .prepare(`DELETE FROM group_items WHERE group_id = ? AND member_user_id = ?`)
        .run(groupId, user.id);
    });
    return { ok: true };
  }

  closeGroup(organizer: UserProfile, groupId: string): GroupOrderView {
    const g = this.getGroupById(organizer, groupId);
    if (!g.is_organizer) throw new AppError("FORBIDDEN", "Only the organizer can close this group order.", 403);
    if (g.status === "ORDERED") throw new AppError("ALREADY_ORDERED", "Group order already placed.", 409);
    this.commerce.db.prepare(`UPDATE group_orders SET status = 'CLOSED' WHERE id = ?`).run(groupId);
    return this.getGroupById(organizer, groupId);
  }

  previewGroupOrder(organizer: UserProfile, groupId: string, deliveryAddress?: string): OrderPreview {
    const g = this.getGroupById(organizer, groupId);
    if (!g.is_organizer) throw new AppError("FORBIDDEN", "Only the organizer can preview checkout.", 403);
    if (g.status === "ORDERED") throw new AppError("ALREADY_ORDERED", "Group order already placed.", 409);
    if (g.status === "OPEN") {
      throw new AppError("GROUP_STILL_OPEN", "Close the group cart before previewing the final order.", 409);
    }
    const allItems = g.members.filter((m) => m.active).flatMap((m) => m.items);
    if (allItems.length === 0) {
      throw new AppError("EMPTY_CART", "Group cart has no items.", 400);
    }
    const rest = this.commerce.getRestaurantById(g.restaurant_id);
    if (!rest.is_open) throw new AppError("RESTAURANT_CLOSED", `${rest.name} is closed.`, 400);

    // Revalidate each item against its owning member's diet & allergen profile
    for (const item of allItems) {
      const owner = this.commerce.getUser(item.member_user_id);
      const dishRow = this.commerce.db.prepare(`SELECT * FROM dishes WHERE id = ?`).get(item.dish_id) as {
        id: string;
        name: string;
        veg_type: "veg" | "egg" | "nonveg";
        jain_friendly: number;
        allergens_json: string | null;
        price: number;
        is_available: number;
        stock: number;
      };
      if (!dishRow.is_available || dishRow.stock < item.quantity) {
        throw new AppError("DISH_UNAVAILABLE", `"${dishRow.name}" is unavailable.`, 400);
      }
      const dietCheck = checkDietCompatibility(owner.diet, {
        name: dishRow.name,
        veg_type: dishRow.veg_type,
        jain_friendly: Boolean(dishRow.jain_friendly),
      });
      if (!dietCheck.ok) throw new AppError("DIET_VIOLATION", dietCheck.reason!, 422);
      const allergenCheck = checkAllergenSafety(owner.allergens, {
        name: dishRow.name,
        veg_type: dishRow.veg_type,
        allergens: dishRow.allergens_json === null ? null : JSON.parse(dishRow.allergens_json),
      });
      if (!allergenCheck.ok) throw new AppError("ALLERGEN_VIOLATION", allergenCheck.reason!, 422);
    }

    const confirmationId = generateId("CNF");
    const cartHash = computeCartHash({
      user_id: organizer.id,
      restaurant_id: rest.id,
      group_id: groupId,
      items: allItems.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.unit_price })),
      total: g.pricing.total,
    });
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 300 * 1000).toISOString();
    const requiresReconfirm = g.pricing.total > HIGH_VALUE_THRESHOLD_INR;

    const previewItems: CartItem[] = allItems.map((i) => ({
      id: i.id,
      dish_id: i.dish_id,
      dish_name: `${i.dish_name} (${i.member_name})`,
      restaurant_id: rest.id,
      restaurant_name: rest.name,
      veg_type: i.veg_type,
      jain_friendly: false,
      allergens: [],
      unit_price: i.unit_price,
      quantity: i.quantity,
      line_total: i.line_total,
      prep_minutes: g.pricing.prep_minutes,
    }));

    const preview: OrderPreview = {
      confirmation_id: confirmationId,
      cart_hash: cartHash,
      user_id: organizer.id,
      restaurant_id: rest.id,
      restaurant_name: rest.name,
      delivery_address: deliveryAddress?.trim() || `${organizer.city} (Group Delivery)`,
      items: previewItems,
      pricing: g.pricing,
      diet_ok: true,
      allergens_ok: true,
      requires_reconfirmation: requiresReconfirm,
      reconfirm_reason: requiresReconfirm
        ? `Group order total ₹${g.pricing.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Re-confirm explicitly.`
        : null,
      expires_at: expiresAt,
      message: `Group order preview ready for ${g.name}: ₹${g.pricing.total} total.`,
    };

    this.commerce.db
      .prepare(
        `INSERT INTO order_confirmations (
          id, user_id, restaurant_id, cart_hash, snapshot_json, total,
          requires_high_value_reconfirm, created_at, expires_at, group_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        confirmationId,
        organizer.id,
        rest.id,
        cartHash,
        JSON.stringify(preview),
        g.pricing.total,
        requiresReconfirm ? 1 : 0,
        now.toISOString(),
        expiresAt,
        groupId
      );

    return preview;
  }

  placeGroupOrder(
    organizer: UserProfile,
    groupId: string,
    confirmationId: string,
    options?: { reconfirmed_high_value?: boolean }
  ): OrderRecord {
    return withTransaction(this.commerce.db, () => {
      const conf = this.commerce.db
        .prepare(`SELECT * FROM order_confirmations WHERE id = ? AND group_id = ?`)
        .get(confirmationId, groupId) as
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
          }
        | undefined;
      if (!conf) throw new AppError("CONFIRMATION_NOT_FOUND", "Invalid group confirmation ID.", 404);
      if (conf.user_id !== organizer.id) throw new AppError("FORBIDDEN", "Only the organizer can place this group order.", 403);
      if (conf.used_at) throw new AppError("CONFIRMATION_REPLAY", "Confirmation ID already used.", 409);
      if (new Date(conf.expires_at).getTime() <= Date.now()) throw new AppError("CONFIRMATION_EXPIRED", "Confirmation expired.", 410);
      if (conf.requires_high_value_reconfirm && !options?.reconfirmed_high_value) {
        throw new AppError("HIGH_VALUE_RECONFIRM_REQUIRED", "Explicit re-confirmation required above ₹2,000.", 422);
      }

      const g = this.getGroupById(organizer, groupId);
      if (g.status === "ORDERED") throw new AppError("ALREADY_ORDERED", "Group order already placed.", 409);

      const now = new Date().toISOString();
      const claim = this.commerce.db
        .prepare(`UPDATE order_confirmations SET used_at = ? WHERE id = ? AND used_at IS NULL`)
        .run(now, confirmationId);
      if (claim.changes === 0) throw new AppError("CONFIRMATION_REPLAY", "Confirmation already consumed.", 409);

      const snapshot = JSON.parse(conf.snapshot_json) as OrderPreview;
      const orderId = generateId("ORD");

      this.commerce.db
        .prepare(
          `INSERT INTO orders (
            id, user_id, restaurant_id, confirmation_id, status, delivery_address,
            items_json, subtotal, delivery_fee, platform_fee, taxes, total,
            eta_minutes, distance_km, group_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderId,
          organizer.id,
          g.restaurant_id,
          confirmationId,
          snapshot.delivery_address,
          JSON.stringify(snapshot.items),
          g.pricing.subtotal,
          g.pricing.delivery_fee,
          g.pricing.platform_fee,
          g.pricing.taxes,
          g.pricing.total,
          g.pricing.eta_minutes,
          g.pricing.distance_km,
          groupId,
          now,
          now
        );

      this.commerce.db
        .prepare(`INSERT INTO order_status_history (id, order_id, status, note, timestamp) VALUES (?, ?, 'PLACED', 'Group order placed', ?)`)
        .run(generateId("OSH"), orderId, now);

      this.commerce.db
        .prepare(`UPDATE group_orders SET status = 'ORDERED', order_id = ? WHERE id = ?`)
        .run(orderId, groupId);

      return this.commerce.getOrderInternal(orderId);
    });
  }
}
