import { z } from "zod";

export const DietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export type Diet = z.infer<typeof DietSchema>;

export const VegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export type VegType = z.infer<typeof VegTypeSchema>;

export const CitySchema = z.enum([
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
]);
export type City = z.infer<typeof CitySchema>;

export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string().trim().min(1).max(64)).default([]),
  city: z.string().trim().min(2).max(64).default("Bengaluru"),
  budget: z.number().finite().positive().max(100000).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export interface UserProfile {
  id: string;
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number | null;
  lat: number;
  lng: number;
  language: "en" | "hinglish" | "hi";
  created_at: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  sanitized_description: string;
  has_injection_warning: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  rating: number;
  is_available: boolean;
  stock: number;
}

export interface CartItem {
  id: string;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface PricingBreakdown {
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  distance_km: number;
  prep_minutes: number;
  travel_minutes: number;
  requires_high_value_reconfirm: boolean;
  exceeds_budget: boolean;
  budget: number | null;
}

export interface CartView {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  item_count: number;
  pricing: PricingBreakdown;
}

export interface OrderPreview {
  confirmation_id: string;
  cart_hash: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: CartItem[];
  pricing: PricingBreakdown;
  diet_ok: boolean;
  allergens_ok: boolean;
  requires_reconfirmation: boolean;
  reconfirm_reason: string | null;
  expires_at: string;
  message: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: OrderStatus;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  distance_km: number;
  created_at: string;
  updated_at: string;
  status_history: Array<{ status: OrderStatus; timestamp: string; note?: string }>;
  can_cancel: boolean;
  group_id?: string | null;
}

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PLACED",
  "ACCEPTED",
]);

export const DEFAULT_CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
};

export const HIGH_VALUE_THRESHOLD_INR = 2000;
