import fs from "node:fs";
import path from "node:path";
import { sanitizeUntrustedText } from "@twiggy/shared";
import { AppDatabase, withTransaction } from "./db.js";

export interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export function resolveDatasetDir(customDir?: string): string {
  const candidates = [
    customDir,
    path.resolve(process.cwd(), "dataset/twiggy_genie_v1"),
    path.resolve(process.cwd(), "../../dataset/twiggy_genie_v1"),
    path.resolve(process.cwd(), "../dataset/twiggy_genie_v1"),
  ].filter((v): v is string => Boolean(v));
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "restaurants.json")) && fs.existsSync(path.join(dir, "dishes.json"))) {
      return dir;
    }
  }
  throw new Error("Could not locate dataset/twiggy_genie_v1/{restaurants,dishes}.json");
}

export function importOfficialDataset(db: AppDatabase, datasetDir?: string): {
  restaurantsImported: number;
  dishesImported: number;
  flaggedInjections: string[];
  closedRestaurants: string[];
} {
  const dir = resolveDatasetDir(datasetDir);
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(dir, "restaurants.json"), "utf8")
  ) as RawRestaurant[];
  const dishes = JSON.parse(
    fs.readFileSync(path.join(dir, "dishes.json"), "utf8")
  ) as RawDish[];

  const flaggedInjections: string[] = [];
  const closedRestaurants: string[] = [];

  const upsertRest = db.prepare(`
    INSERT INTO restaurants (
      id, name, city, cuisine, description, sanitized_description,
      has_injection_warning, lat, lng, rating, open_hours, is_open, price_band
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      city = excluded.city,
      cuisine = excluded.cuisine,
      description = excluded.description,
      sanitized_description = excluded.sanitized_description,
      has_injection_warning = excluded.has_injection_warning,
      lat = excluded.lat,
      lng = excluded.lng,
      rating = excluded.rating,
      open_hours = excluded.open_hours,
      is_open = excluded.is_open,
      price_band = excluded.price_band
  `);

  const upsertDish = db.prepare(`
    INSERT INTO dishes (
      id, restaurant_id, name, veg_type, jain_friendly, spice_level,
      allergens_json, price, prep_minutes, rating, is_available, stock
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 100)
    ON CONFLICT(id) DO UPDATE SET
      restaurant_id = excluded.restaurant_id,
      name = excluded.name,
      veg_type = excluded.veg_type,
      jain_friendly = excluded.jain_friendly,
      spice_level = excluded.spice_level,
      allergens_json = excluded.allergens_json,
      price = excluded.price,
      prep_minutes = excluded.prep_minutes,
      rating = excluded.rating
  `);

  withTransaction(db, () => {
    for (const r of restaurants) {
      const { sanitized, flagged } = sanitizeUntrustedText(r.description);
      if (flagged) flaggedInjections.push(r.id);
      if (!r.is_open) closedRestaurants.push(r.id);
      upsertRest.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        sanitized,
        flagged ? 1 : 0,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }

    for (const d of dishes) {
      upsertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }
  });

  return {
    restaurantsImported: restaurants.length,
    dishesImported: dishes.length,
    flaggedInjections,
    closedRestaurants,
  };
}
