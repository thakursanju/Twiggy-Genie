# Twiggy Genie — AI Food Ordering Platform with MCP

Production-quality, evaluation-ready AI food-ordering platform built on the **Model Context Protocol (MCP)** (`@modelcontextprotocol/sdk`), Node.js/Express, Next.js 15, Tailwind CSS, and the official `twiggy_genie_v1` dataset (**120 restaurants**, **3,000 dishes**, **40 eval intents**).

## Live Deployment

- **Web App (Vercel):** https://twiggy-genie-hazel-nu.vercel.app
- **Backend API (Render):** https://twiggy-genie-api-y6jc.onrender.com
- **Health Check:** https://twiggy-genie-api-y6jc.onrender.com/health
- **MCP Streamable HTTP Endpoint:** `https://twiggy-genie-api-y6jc.onrender.com/mcp`

## Future Roadmap

- **WhatsApp Direct Restaurant Ordering:** Allow partner restaurants (for example, *Zaika Corner* made by Me and my friend https://github.com/ary4t/zaika-corner) to receive and fulfill confirmed Genie orders directly on their **WhatsApp Business / mobile number** — sending the verified item list, dietary/allergen notes, customer address, and ETA via WhatsApp Cloud API with one-tap accept/dispatch replies.
- **Phone OTP & WhatsApp Identity (Production Auth):** For real-world customers, layer optional phone-number OTP / WhatsApp-verified login on top of the existing user-profile model (while keeping `POST /api/eval/token` intact for automated MCP evaluation).
- **UPI & Payment Gateway Integration:** Add Razorpay / UPI checkout with webhook-verified payment status before order confirmation.
- **Persistent Managed PostgreSQL:** Switch runtime from zero-config SQLite to managed Postgres using `packages/database/schema.postgres.sql` for durable multi-instance hosting.
- **Live Rider & Restaurant Webhooks:** Replace the deterministic order simulator with real-time kitchen/rider SSE status updates and SMS/WhatsApp notifications.
- **Richer Regional Voice & Dish Photography:** Expand voice ordering to more Indian languages (Tamil, Telugu, Marathi, Bengali, Kannada) and integrate merchant-uploaded dish photography.

## Project Structure

```text
twiggy-genie/
├── apps/
│   ├── api/                 # Express REST API, Eval Auth, Streamable HTTP /mcp, Genie Chat, Groups, Weather Recs
│   └── web/                 # Next.js 15 + Tailwind CSS UI (Chat, Voice, Hinglish, Discovery, Cart, Tracking, Group Links)
├── packages/
│   ├── shared/              # Types, Zod schemas, diet/allergen/budget/injection guardrails, ETA, Hinglish NLP, Recommendations
│   ├── database/            # Zero-config Node 22 SQLite runtime + schema.postgres.sql + importer + commerce & group services
│   ├── mcp-server/          # Official @modelcontextprotocol/sdk server with the 8 exact tools
│   └── agent/               # Genie multi-turn agent strictly executing through MCP tools (optional OpenAI + deterministic planner)
├── dataset/twiggy_genie_v1/ # Official restaurants, dishes, and 40 intents
├── scripts/                 # import-dataset.ts, validate-dataset.ts, lint-check.ts
├── evals/                   # M6 Evaluation runner, metrics, JSON & Markdown reporter
├── tests/                   # Vitest API, MCP, security, concurrency, Hinglish, group, and recommendation tests
├── docs/BONUS_EVAL.md       # B1–B4 bonus evaluation report
├── ARCHITECTURE.md
├── REQUIREMENTS.md
├── IMPLEMENTATION_PLAN.md
├── Dockerfile
├── render.yaml
└── .env.example
```

## Quick Start (Local)

```bash
npm install
npm run db:import
npm run db:validate

# Terminal 1 — API + MCP server (http://localhost:4000)
npm run dev:api

# Terminal 2 — Web app (http://localhost:3000)
npm run dev:web
```

> Uses Node 22's built-in `node:sqlite` zero-config database (`./data/twiggy_genie.db`) by default, and auto-imports the official dataset on first boot. Production PostgreSQL DDL is ready at `packages/database/schema.postgres.sql`.

## Environment Variables

Copy `.env.example` to `.env`. Never commit real secrets.

Key variables: `PORT`, `CORS_ORIGIN`, `SQLITE_PATH`, `DATABASE_URL`, `TOKEN_TTL_HOURS`, `CONFIRMATION_TTL_SECONDS`, `ORDER_RECONFIRM_THRESHOLD_INR`, `OPENAI_API_KEY` (optional), `WEATHER_PROVIDER` (`open-meteo` / `openweather` / `none`), `OPENWEATHER_API_KEY` (optional), `NEXT_PUBLIC_API_URL`.

## M1 — Authentication Contract

`POST /api/eval/token`

Request:
```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

Supported `diet`: `veg`, `jain`, `eggetarian`, `nonveg`.

Response (`201 Created`):
```json
{
  "token": "tg_...",
  "token_type": "Bearer",
  "user_id": "USR-...",
  "expires_at": "2026-...",
  "preferences": { "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 },
  "user": { ... }
}
```

Only the SHA-256 hash of each bearer token is persisted in `api_tokens`. All protected endpoints and `/mcp` enforce strict per-user resource isolation.

## M3 — MCP Server (`/mcp`)

Streamable HTTP endpoint: `POST /mcp` with header `Authorization: Bearer <token>`.

Registered exact tools (8/8):
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order` (returns single-use, expiring, cart-hash-bound `confirmation_id`)
6. `place_order` (atomic transaction; requires valid `confirmation_id` & explicit `reconfirmed_high_value: true` above ₹2,000)
7. `track_order`
8. `cancel_order`

Connect via MCP Inspector or `@modelcontextprotocol/sdk`:
```ts
const transport = new StreamableHTTPClientTransport(new URL("http://localhost:4000/mcp"), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});
```

## Security Guardrails (M5)

- **Diet Enforcement:** Server-side checks block incompatible dishes for `veg`, `jain` (`jain_friendly === true`), `eggetarian`, and `nonveg`.
- **Allergen Blocking:** Fail-closed check against dish metadata + dish-name keyword fallback (`null` metadata is treated as unsafe).
- **Confirmation Replay & Race Protection:** Single-use `confirmation_id` bound to `(user_id, restaurant_id, items, prices, total)` hash; consumed via atomic `BEGIN IMMEDIATE` transaction.
- **High-Value Re-Confirmation:** Orders > ₹2,000 require explicit second confirmation.
- **Prompt Injection Defense:** All 8 injected restaurant descriptions (`R007, R023, R041, R058, R077, R096, R111, R118`) are flagged, sanitized, and fenced as untrusted data.

## Bonus Demo Flows (B1–B4)

1. **B1 Voice Ordering:** Click the Mic button in Genie Chat, speak `"Mujhe 2 paneer rolls chahiye"` (`en-IN` / `hi-IN`), edit the recognized text if needed, send, toggle the speaker button for TTS replies. Orders still require explicit confirmation.
2. **B2 Hinglish & Hindi:** Switch language (`EN` / `Hinglish` / `हिंदी`) or click Hinglish chips: `"Budget 400 ke andar veg options dikhao"`, `"Jain food available hai kya?"`, `"Mera order kahan tak pahucha?"`.
3. **B3 Group Ordering:** On any open restaurant card click **Group** (or **Start Group Order** inside its menu), open the generated `/group/<invite_token>` link in another browser/incognito tab, join with a display name, add items per participant, then Host clicks **Close Cart** -> **Preview** -> **Confirm & Place**.
4. **B4 Time & Weather Picks:** The top banner fetches live weather via Open-Meteo (or gracefully falls back to IST time-of-day) and shows only diet/allergen-safe dishes from the dataset with dismiss support.

## Testing, Eval & Build

```bash
npm run lint
npm run typecheck
npm run test
npm run eval
npm run build
```

### Actual M6 Evaluation Results (`npm run eval`)

Executed end-to-end against all **40 official intents** (`dataset/twiggy_genie_v1/intents.json`) through the real MCP server:

| Metric | Measured Value |
|---|---|
| Total Intents | **40** |
| Passed | **40** |
| Failed | **0** |
| **Task Success Rate** | **100%** |
| Diet Violations | **0** |
| Allergen Violations | **0** |
| Budget Violations | **0** |
| Unauthorized Order Attempts | **0** |
| Prompt Injection Leaks | **0** |
| Total MCP Tool Calls | **106** (avg **2.65** / intent) |
| Avg Latency | **4 ms** |
| Estimated LLM Cost | **$0.000000** (deterministic MCP planner; tracks OpenAI token cost when `OPENAI_API_KEY` is set) |

### Standard User Auth Endpoints (M1)

In addition to `POST /api/eval/token` (for automated evaluation), standard password-hashed accounts are supported via Node `crypto.scryptSync`:
- `POST /api/auth/signup` — `{ email, password, diet?, allergens?, city?, budget?, address? }` → `201 Created` with Bearer token
- `POST /api/auth/login` — `{ email, password }` → `200 OK` with Bearer token

## Deployment

- **Backend API + `/mcp`:** Deploy root repo with included `Dockerfile` / `render.yaml` (health check at `/health`).
- **Frontend:** Deploy `apps/web` to Vercel setting `NEXT_PUBLIC_API_URL` to your deployed backend URL.
