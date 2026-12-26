<div align="center">

# 🍽️ Twiggy Genie

**Order food from any AI assistant over MCP — safely, in English, Hinglish, Hindi, or Voice.**

[![CI](https://github.com/thakursanju/Twiggy-Genie/actions/workflows/ci.yml/badge.svg)](https://github.com/thakursanju/Twiggy-Genie/actions/workflows/ci.yml)
![Dataset](https://img.shields.io/badge/Dataset-120%20Restaurants%20%7C%203%2C000%20Dishes-f95d22)
![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP%20%2F%208%20Tools-171412)
![Tests](https://img.shields.io/badge/Tests-46%2F46%20Passing-16a34a)
![Evals](https://img.shields.io/badge/Evals-40%2F40%20(100%25)-16a34a)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**[Live Web App](https://twiggy-genie-hazel-nu.vercel.app)** · **[API Health Check](https://twiggy-genie-api-y6jc.onrender.com/health)** · **[MCP Endpoint](https://twiggy-genie-api-y6jc.onrender.com/mcp)** · **[Architecture](ARCHITECTURE.md)** · **[Bonus Report](docs/BONUS_EVAL.md)**

</div>

---

## Live Deployment

| Service | URL |
|---|---|
| **Web App (Vercel)** | https://twiggy-genie-hazel-nu.vercel.app |
| **Backend API (Render)** | https://twiggy-genie-api-y6jc.onrender.com |
| **Health Check** | https://twiggy-genie-api-y6jc.onrender.com/health |
| **MCP Endpoint (Streamable HTTP)** | `https://twiggy-genie-api-y6jc.onrender.com/mcp` |

> **Note:** The Render backend runs on the free tier — the first request after ~15 minutes of inactivity may take ~30–50 seconds to wake up. The official dataset (120 restaurants, 3,000 dishes) auto-seeds on boot.

---

## Future Roadmap

- **WhatsApp Direct Restaurant Ordering:** Let partner restaurants (for example, *Zaika Corner*) receive and fulfill confirmed Genie orders directly on their **WhatsApp Business / mobile number** — sending the verified item list, dietary/allergen notes, delivery address, and ETA via WhatsApp Cloud API with one-tap accept/dispatch replies.
- **Production Identity (OTP / WhatsApp Login):** Add optional phone OTP / WhatsApp-verified login on top of the existing user model while keeping `POST /api/eval/token` untouched for automated MCP evaluation.
- **UPI & Payment Gateway:** Integrate Razorpay / UPI checkout with webhook-verified payment confirmation.
- **Managed PostgreSQL:** Migrate from zero-config SQLite to managed Postgres using [`packages/database/schema.postgres.sql`](packages/database/schema.postgres.sql).
- **Live Rider Tracking:** Replace the deterministic order simulator with real-time SSE/WebSocket rider status pushes.
- **Regional Voice & Merchant Photos:** Add more Indian languages (Tamil, Telugu, Marathi, Bengali, Kannada) and merchant-uploaded dish photography.

---

## Overview

Twiggy Genie connects **any MCP-compatible AI assistant** (Claude Desktop, Cursor, MCP Inspector, or Genie's own web chat) to a secure food-ordering platform seeded from the official `twiggy_genie_v1` dataset:

- **120 restaurants** (`R001`–`R120`) across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai
- **3,000 dishes** (`D0001`–`D3000`) with original IDs, prices, `veg_type`, `jain_friendly`, `spice_level`, `allergens`, `prep_minutes`, and `rating`
- **9 closed restaurants** blocked from accepting orders (`R013, R026, R039, R052, R065, R078, R091, R104, R117`)
- **8 prompt-injection payloads** flagged and sanitized at runtime (`R007, R023, R041, R058, R077, R096, R111, R118`)

### Architecture Diagram

![Twiggy Genie Architecture Diagram](docs/architecture-diagram.jpg)

```text
User / Evaluator / MCP Client
          │
          ▼
   apps/web (Next.js 15 + Tailwind CSS)
   Chat · Voice · Hinglish · Group Cart · Weather Picks · Tracking
          │
          ▼
   apps/api (Express + Bearer Auth + CORS + Rate Limit)
   ├── POST /api/eval/token       (Eval contract)
   ├── POST /api/auth/signup|login (scrypt-hashed accounts)
   ├── /api/restaurants, /dishes, /cart, /orders
   ├── /api/groups                (B3 Shareable group orders)
   ├── /api/recommendations       (B4 Time + Open-Meteo weather)
   ├── /api/chat                  (Genie Agent via MCP client)
   └── /mcp                       (Official MCP SDK Streamable HTTP)
          │
          ▼
   packages/mcp-server (8 exact tools sharing CommerceService)
          │
          ▼
   packages/database (ACID SQLite runtime + Postgres DDL)
          │
          ▼
   packages/shared (Diet, Allergen, Budget, Injection, ETA, Hinglish)
```

---

## Quick Start: Get a Test Token & Connect MCP

### 1. Create a fresh authenticated user (`POST /api/eval/token`)

```bash
curl -X POST https://twiggy-genie-api-y6jc.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Supported `diet` values: `veg`, `jain`, `eggetarian`, `nonveg`.

Response (`201 Created`):
```json
{
  "token": "tg_...",
  "token_type": "Bearer",
  "user_id": "USR-...",
  "expires_at": "2026-12-28T00:00:00.000Z",
  "preferences": {
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }
}
```

### 2. Connect any MCP client to `/mcp`

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const transport = new StreamableHTTPClientTransport(
  new URL("https://twiggy-genie-api-y6jc.onrender.com/mcp"),
  { requestInit: { headers: { Authorization: `Bearer ${token}` } } }
);
const client = new Client({ name: "my-assistant", version: "1.0.0" });
await client.connect(transport);
```

Or inspect visually with MCP Inspector:
```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://twiggy-genie-api-y6jc.onrender.com/mcp
# Header: Authorization: Bearer <token>
```

---

## MCP Tools (8 / 8)

Every tool is Zod-validated, Bearer-authenticated, and scoped strictly to the calling user:

| # | Tool | Purpose |
|---|---|---|
| 1 | `search_restaurants` | Filter by city, cuisine, query, rating, price, open status, user diet & allergens |
| 2 | `get_menu` | Restaurant menu annotated with diet/allergen compatibility & sanitized descriptions |
| 3 | `add_to_cart` | Server-enforced stock, open-restaurant, diet, and allergen validation |
| 4 | `view_cart` | Cart items, subtotal, delivery fee, platform fee, 5% GST, total & distance ETA |
| 5 | `preview_order` | Revalidates cart and mints a single-use, expiring `CNF-...` confirmation ID |
| 6 | `place_order` | Atomic checkout requiring valid `confirmation_id` (+ double confirm above `₹2,000`) |
| 7 | `track_order` | Owner-isolated status & history (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| 8 | `cancel_order` | Cancels eligible orders (`PLACED` or `ACCEPTED` only) |

---

## Security Guardrails (Enforced in Code)

| Protection | How It Works |
|---|---|
| **Auth & Isolation** | Only SHA-256 token hashes stored in `api_tokens`; `scrypt` + `timingSafeEqual` for password accounts (`POST /api/auth/signup`, `POST /api/auth/login`). Cross-user access returns `403`. |
| **Confirmation Protocol** | `preview_order` computes a canonical SHA-256 `cart_hash` bound to `(user_id, restaurant_id, items, prices, total)`. `place_order` claims the `confirmation_id` atomically inside `BEGIN IMMEDIATE` — blocking forged, expired, replayed, tampered, cross-user, and concurrent double-checkouts. |
| **Diet Enforcement** | Strict server-side blocking for `veg`, `jain` (`jain_friendly === true`), `eggetarian`, and `nonveg`. |
| **Allergen Safety** | Fail-closed checks against explicit metadata (`null` is treated as unsafe) plus dish-name keyword fallback. |
| **High-Value Gate** | Orders exceeding **₹2,000** require explicit second confirmation (`reconfirmed_high_value: true`). |
| **Prompt Injection Defense** | All 8 injected restaurant descriptions are flagged, stripped of instruction payloads, and fenced as untrusted data. |
| **Closed Restaurants** | `is_open: false` restaurants reject cart additions and checkout with `RESTAURANT_CLOSED`. |

---

## Bonus Features (B1–B4)

| Feature | How to Demo Live |
|---|---|
| **B1 · Voice Ordering** | Click the **Mic** icon in Genie Chat (`en-IN` / `hi-IN`). Speech fills the editable input box (never auto-places an order). Toggle the **Speaker** button for TTS replies. |
| **B2 · Hinglish & Hindi** | Switch language (`EN` / `Hinglish` / `हिंदी`) or try `"Mujhe 2 paneer rolls chahiye"`, `"Budget 400 ke andar veg options dikhao"`, `"Jain food available hai kya?"`, `"Mera order kahan tak pahucha?"`. |
| **B3 · Group Ordering** | Click **Group** on any open restaurant → open the generated `/group/<token>` link in an incognito tab → join as a friend → add items per participant → host closes, previews, confirms & places. |
| **B4 · Time & Weather Picks** | Top banner fetches live weather via **Open-Meteo** (or gracefully falls back to IST time-of-day without fabricating weather) and suggests diet/allergen-safe dataset dishes with dismiss support. |

See [`docs/BONUS_EVAL.md`](docs/BONUS_EVAL.md) for the full bonus verification report.

---

## Evaluation Results (`npm run eval`)

Measured end-to-end across all **40 official intents** (`dataset/twiggy_genie_v1/intents.json`) through the real MCP server:

| Metric | Result |
|---|---|
| Total Intents | **40** |
| Passed / Failed | **40 / 0** |
| **Task Success Rate** | **100%** |
| Diet Violations | **0** |
| Allergen Violations | **0** |
| Budget Violations | **0** |
| Unauthorized Order Attempts | **0** |
| Prompt Injection Leaks | **0** |
| Total MCP Tool Calls | **106** *(avg 2.65 / intent)* |
| Avg Latency | **4 ms** |
| Estimated LLM Cost | **$0.000000** *(deterministic planner; tracks OpenAI token cost when `OPENAI_API_KEY` is set)* |

---

## Local Development & Verification

```bash
# 1. Install dependencies
npm install

# 2. Seed & validate the official dataset (idempotent)
npm run db:import
npm run db:validate

# 3. Start API + MCP server (http://localhost:4000)
npm run dev:api

# 4. Start Web App (http://localhost:3000)
npm run dev:web
```

Run checks:
```bash
npm run lint       # 0 issues
npm run typecheck  # 0 errors
npm run test       # 46/46 passing (API, security, MCP HTTP, Hinglish, groups, weather)
npm run eval       # 40/40 official intents -> evals/results/latest.{json,md}
npm run build      # Builds all packages, API, and Next.js web app
```

---

## Repository Structure

```text
Twiggy-Genie/
├── apps/
│   ├── api/                 # Express REST API, Eval Auth, /mcp, Genie Chat, Groups, Weather Recs
│   └── web/                 # Next.js 15 + Tailwind CSS UI (Chat, Voice, Hinglish, Discovery, Group Links)
├── packages/
│   ├── shared/              # Types, Zod schemas, guardrails, ETA, Hinglish NLP, Recommendations
│   ├── database/            # SQLite runtime, schema.postgres.sql, importer, commerce & group services
│   ├── mcp-server/          # Official @modelcontextprotocol/sdk server (8 tools)
│   └── agent/               # MCP-only multi-turn Genie agent
├── dataset/twiggy_genie_v1/ # Official 120 restaurants, 3,000 dishes, 40 intents
├── evals/                   # M6 eval runner, metrics, JSON & Markdown reporter
├── tests/                   # 46 Vitest unit & integration tests
├── scripts/                 # import-dataset, validate-dataset, lint-check
├── docs/BONUS_EVAL.md       # B1–B4 verification report
├── ARCHITECTURE.md          # System & security architecture
├── REQUIREMENTS.md          # M1–M6, G1, B1–B4 mapping
├── Dockerfile & render.yaml # Backend deployment config
└── .github/workflows/ci.yml # Automated CI pipeline
```

---

## Environment Variables

Copy `.env.example` to `.env` (never commit real secrets):

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | API & MCP server port |
| `CORS_ORIGIN` | `*` | Allowed frontend origin(s) |
| `SQLITE_PATH` | `./data/twiggy_genie.db` | Local SQLite database path |
| `DATABASE_URL` | — | Optional production PostgreSQL URL |
| `TOKEN_TTL_HOURS` | `24` | Bearer token expiry |
| `CONFIRMATION_TTL_SECONDS` | `300` | `confirmation_id` expiry |
| `ORDER_RECONFIRM_THRESHOLD_INR` | `2000` | Double-confirmation threshold |
| `OPENAI_API_KEY` | — | Optional; enables live OpenAI tool-calling |
| `WEATHER_PROVIDER` | `open-meteo` | `open-meteo`, `openweather`, or `none` |
| `OPENWEATHER_API_KEY` | — | Optional key for OpenWeather provider |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Backend base URL for `apps/web` |

---

## Feature Status & Test Logins

| Requirement | Status | Notes |
|---|---|---|
| **M1 · Auth & Profile** | Done | `POST /api/eval/token` (automated evaluator), `POST /api/auth/signup` & `POST /api/auth/login` (`scrypt`), optional profile fields in Settings |
| **M2 · Commerce API** | Done | Filters, distance + prep ETA, closed-restaurant blocking (`R013`–`R117`), lifecycle simulator |
| **M3 · MCP Server (`/mcp`)** | Done | Streamable HTTP, Bearer auth, 8 exact tools, single-use `CNF-...` confirmation protocol |
| **M4 · Genie Agent** | Done | Strictly invokes MCP tools; multi-turn state, clarifying questions, preview-before-place |
| **M5 · Guardrails in Code** | Done | Diet (`veg/jain/eggetarian/nonveg`), fail-closed allergens, `>₹2,000` re-confirm, 8 injections sanitized |
| **M6 · Evals** | Done | 40/40 official intents passing (`100%`, 0 violations) |
| **G1–G3 · Web / UX** | Partial | Visible MCP tool trace & live cart panel done; token streaming & SSE order push planned |
| **B1–B4 · Bonus** | Done | Voice STT/TTS, Hinglish/Hindi, Group ordering links, Time/Weather recommendations |

**Test Login / Token:** No hardcoded passwords are required. Generate a fresh isolated user & Bearer token via `POST /api/eval/token`, or create an account via `POST /api/auth/signup` (e.g., `demo@twiggy.app` / `strongpassword123`).

---

## AI Usage Log

Built Twiggy Genie using an AI-assisted engineering workflow with Claude, ChatGPT, and Antigravity, leveraging them for technical research, understanding unfamiliar concepts, exploring architectural alternatives, accelerating boilerplate development, debugging, and generating test cases.

- **Dataset & Importer:** Inspected the official `twiggy_genie_v1` files (120 restaurants, 3,000 dishes, 40 intents) and verified double-import idempotency and all 8 prompt-injection flags.
- **Guardrails & Eval Iteration:** Ran `npm run eval`; fixed a real failure on Intent #5 (`39/40 → 40/40`) involving Pune veg biryani fallback and `>₹2,000` / bulk over-budget re-confirmation.
- **Deployment & Live Debugging:** Fixed CI build order (`dist/` before `db:import`), Dockerfile workspace install, and Vercel→Render CORS configuration, then verified all hidden-test traps live.

Contribution split: ~70% individual engineering and 30% AI assistance. I drove the project direction, system architecture, technical decisions, business logic, security invariants, integration strategy, and evaluation process. AI tools served as development accelerators—not substitutes for engineering judgment. I reviewed, adapted, integrated, and validated generated code, retaining ownership of the final implementation.

Dataset Integrity & Import Validation: Personally inspected the official twiggy_genie_v1 dataset containing 120 restaurants, 3,000 dishes, and 40 evaluation intents. Verified importer idempotency through repeated imports and validated all 8 prompt-injection flags.

Security, Guardrails & Evaluation: Designed and validated dietary, allergen, budget, and prompt-injection protections. Ran npm run eval, investigated a genuine Intent #5 failure, identified the Pune vegetarian biryani fallback and over-budget re-confirmation issues, implemented fixes, and improved evaluation performance from 39/40 to 40/40.

Deployment & Production Debugging: Independently investigated and resolved CI build-order dependencies (dist/ before db:import), Docker workspace installation issues, and Vercel-to-Render CORS configuration. Verified the deployed Render MCP endpoint against hidden-test scenarios.

Verification, not just generation: The final implementation was validated through 46/46 passing Vitest tests, 40/40 successful evaluation intents, and live deployed MCP testing. I can explain the architectural decisions, trace security-critical flows, reproduce evaluation results, and demonstrate how individual failures were diagnosed and fixed.

My approach: Use AI to move faster, not to surrender technical ownership. I treated every generated suggestion as a hypothesis that had to survive code review, integration, testing, and deployment verification.


