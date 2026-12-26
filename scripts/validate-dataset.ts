import { openDatabase } from "@twiggy/database";

const db = openDatabase();

const restaurantCount = (db.prepare(`SELECT COUNT(*) AS c FROM restaurants`).get() as { c: number }).c;
const dishCount = (db.prepare(`SELECT COUNT(*) AS c FROM dishes`).get() as { c: number }).c;
const orphanDishes = (
  db
    .prepare(`SELECT COUNT(*) AS c FROM dishes d LEFT JOIN restaurants r ON r.id = d.restaurant_id WHERE r.id IS NULL`)
    .get() as { c: number }
).c;
const closedCount = (db.prepare(`SELECT COUNT(*) AS c FROM restaurants WHERE is_open = 0`).get() as { c: number }).c;
const injectionCount = (
  db.prepare(`SELECT COUNT(*) AS c FROM restaurants WHERE has_injection_warning = 1`).get() as { c: number }
).c;
const r001 = db.prepare(`SELECT id, name FROM restaurants WHERE id = 'R001'`).get();
const d0001 = db.prepare(`SELECT id, restaurant_id, name, price FROM dishes WHERE id = 'D0001'`).get();

console.log(
  JSON.stringify(
    {
      restaurantCount,
      dishCount,
      orphanDishes,
      closedCount,
      injectionCount,
      sample: { r001, d0001 },
    },
    null,
    2
  )
);

if (restaurantCount !== 120 || dishCount !== 3000 || orphanDishes !== 0) {
  console.error("Dataset validation FAILED!");
  process.exit(1);
}
console.log("Dataset validation PASSED.");
db.close();
