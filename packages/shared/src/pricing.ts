import { HIGH_VALUE_THRESHOLD_INR, PricingBreakdown } from "./types.js";

/** Great-circle distance in kilometers using the Haversine formula. */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Calculate delivery ETA strictly from prep time and distance-based travel time.
 * Assumes ~20 km/h city delivery speed (3 min/km) plus 3 min pickup/handoff buffer.
 */
export function calculateEta(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): { eta_minutes: number; distance_km: number; prep_minutes: number; travel_minutes: number } {
  const distance_km = haversineKm(restLat, restLng, userLat, userLng);
  const travel_minutes = Math.max(4, Math.ceil(distance_km * 3.0 + 3));
  const prep = Math.max(5, Math.ceil(prepMinutes));
  return {
    eta_minutes: prep + travel_minutes,
    distance_km,
    prep_minutes: prep,
    travel_minutes,
  };
}

/** Parse "HH:MM-HH:MM" (supporting overnight spans like "18:00-02:00") and verify current time. */
export function isWithinOpenHours(openHours: string, date: Date = new Date()): boolean {
  const m = openHours.match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
  if (!m) return true;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  // Use IST (UTC+5:30) for Indian restaurant hours
  const istMinutes = (date.getUTCHours() * 60 + date.getUTCMinutes() + 330) % (24 * 60);
  if (start <= end) {
    return istMinutes >= start && istMinutes <= end;
  }
  // Overnight window (e.g., 18:00-02:00)
  return istMinutes >= start || istMinutes <= end;
}

/** Compute transparent INR pricing breakdown including fees and GST. */
export function calculatePricing(params: {
  subtotal: number;
  maxPrepMinutes: number;
  restLat: number;
  restLng: number;
  userLat: number;
  userLng: number;
  budget: number | null;
  highValueThreshold?: number;
}): PricingBreakdown {
  const threshold = params.highValueThreshold ?? HIGH_VALUE_THRESHOLD_INR;
  const subtotal = Math.round(params.subtotal * 100) / 100;
  if (subtotal <= 0) {
    return {
      subtotal: 0,
      delivery_fee: 0,
      platform_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: 0,
      distance_km: 0,
      prep_minutes: 0,
      travel_minutes: 0,
      requires_high_value_reconfirm: false,
      exceeds_budget: false,
      budget: params.budget,
    };
  }
  const eta = calculateEta(
    params.maxPrepMinutes,
    params.restLat,
    params.restLng,
    params.userLat,
    params.userLng
  );
  // Distance-tiered delivery fee (₹25 base + ₹5/km, capped at ₹80, free over ₹999)
  const delivery_fee = subtotal >= 999 ? 0 : Math.min(80, Math.round(25 + eta.distance_km * 5));
  const platform_fee = 5;
  const taxes = Math.round(subtotal * 0.05); // 5% GST
  const total = Math.round((subtotal + delivery_fee + platform_fee + taxes) * 100) / 100;
  return {
    subtotal,
    delivery_fee,
    platform_fee,
    taxes,
    total,
    eta_minutes: eta.eta_minutes,
    distance_km: eta.distance_km,
    prep_minutes: eta.prep_minutes,
    travel_minutes: eta.travel_minutes,
    requires_high_value_reconfirm: total > threshold,
    exceeds_budget: params.budget !== null ? total > params.budget : false,
    budget: params.budget,
  };
}
