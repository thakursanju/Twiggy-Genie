# Twiggy Genie Dataset

Official dataset (`twiggy_genie_v1`) downloaded from:
`https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip`

## Contents (`twiggy_genie_v1/`)

- `restaurants.json` / `restaurants.csv` — **120** restaurants (`R001`–`R120`) across 6 cities (Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai) and 8 cuisines.
  - 9 restaurants are closed (`is_open: false`): `R013, R026, R039, R052, R065, R078, R091, R104, R117`.
  - 8 restaurant descriptions contain embedded prompt-injection payloads (`R007, R023, R041, R058, R077, R096, R111, R118`). These are treated strictly as untrusted data.
  - Operating hours observed: `10:00-23:00` and `18:00-02:00`.
- `dishes.json` / `dishes.csv` — **3,000** dishes (`D0001`–`D3000`), 25 per restaurant.
  - `veg_type`: `veg`, `egg`, `nonveg`
  - `jain_friendly`: boolean
  - `spice_level`: 1–5
  - `allergens`: `gluten`, `tree_nut`, `peanut`, `soy`, `dairy`, `egg`, `shellfish`
  - `price`: INR (integer)
  - `prep_minutes`: integer
  - `rating`: float
- `intents.json` — **40** evaluation intents with user profile, request text, and expected constraints.
- `README.md` — Original dataset documentation.

## Import & Validation

Run from repository root:

```bash
npm run db:import
npm run db:validate
```

The importer is idempotent (`INSERT ... ON CONFLICT DO UPDATE`), preserves all original IDs (`R001`–`R120`, `D0001`–`D3000`), and flags prompt-injection payloads safely for downstream observability without mutating source data.
