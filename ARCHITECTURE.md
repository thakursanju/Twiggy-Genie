# Twiggy Genie — Architecture

![Twiggy Genie Architecture Diagram](docs/architecture-diagram.jpg)

```text
User / External MCP Client / Evaluator
   │
   ├──► apps/web (Next.js 15, React, Tailwind CSS, Voice STT/TTS, Group UI)
   │        │
   │        ▼
   └──► apps/api (Express + CORS + Helmet + Rate Limit + Bearer Auth)
            ├── POST /api/eval/token           (M1: hashed opaque token + user profile)
            ├── /api/restaurants, /api/dishes  (M2: catalog & strict filters)
            ├── /api/cart, /api/orders         (M2: transactional commerce + ETA + lifecycle)
            ├── /api/groups                    (B3: shareable token group carts)
            ├── /api/recommendations           (B4: time-of-day + Open-Meteo/OpenWeather)
            ├── /api/chat                      (M4: Genie Agent via internal MCP client)
            └── /mcp                           (M3: Official MCP SDK Streamable HTTP)
                     │
                     ▼
            packages/mcp-server (8 exact tools sharing CommerceService)
                     │
                     ▼
            packages/database (ACID transactions, SQLite runtime + Postgres schema)
                     │
                     ▼
            packages/shared (Zod, Diet/Allergen/Budget/Injection guardrails, Hinglish, ETA)
```

## Security Boundaries

1. **Auth & Isolation:** `POST /api/eval/token` generates a 32-byte random token, stores only its SHA-256 hash in `api_tokens`, and binds every cart, order, confirmation ID, and conversation to `user_id`.
2. **Confirmation ID Protocol:** `preview_order` snapshots a canonical SHA-256 hash of `(user_id, restaurant_id, items[], prices[], total_inr)` and stores a single-use token with TTL (`CONFIRMATION_TTL_SECONDS`, default 300s). `place_order` validates ownership, expiry, unused state, restaurant open status, diet/allergens, re-computed cart hash, and >₹2,000 re-confirmation flag inside a single `BEGIN IMMEDIATE` transaction.
3. **Untrusted Data Isolation:** All restaurant descriptions and dish strings pass through `sanitizeUntrustedText()` before entering LLM prompts or agent responses, and backend guardrails enforce policy independently of the model.
4. **MCP-Only Agent Execution:** `packages/agent` invokes commerce mutations strictly through the official MCP client calling `/mcp` (never mutating the database directly).

## Data Model

Full production PostgreSQL DDL mirrors the SQLite schema in [`packages/database/schema.postgres.sql`](packages/database/schema.postgres.sql).

| Table | Purpose | Key Isolation / Integrity |
|---|---|---|
| `users` | Diet, allergens, city, lat/lng, budget, language | PK `id` (`USR-...`) |
| `api_tokens` | SHA-256 hashed Bearer tokens | PK `token_hash`, FK `user_id`, `expires_at`, `revoked_at` |
| `auth_accounts` | Optional email/password accounts + default address | PK `email`, unique FK `user_id`, `scrypt` salted hash |
| `restaurants` | 120 official venues (`R001`–`R120`) + `sanitized_description` | Indexed by `city`, `cuisine`; `has_injection_warning` flag |
| `dishes` | 3,000 official dishes (`D0001`–`D3000`) | FK `restaurant_id`, indexed by `veg_type`, `price` |
| `cart_items` | Per-user active cart | `UNIQUE(user_id, dish_id)` |
| `order_confirmations` | Single-use preview tokens | `cart_hash`, `expires_at`, `used_at`, `requires_high_value_reconfirm` |
| `orders` | Immutable placed orders + pricing snapshot | Unique FK `confirmation_id`, FK `user_id` |
| `order_status_history` | Append-only lifecycle audit log | FK `order_id`, validated via `ORDER_TRANSITIONS` |
| `group_orders`, `group_members`, `group_items` | Shareable B3 group carts | Hashed invite token, per-member ownership checks |
| `conversations`, `messages` | Persisted chat history & MCP tool call traces | Scoped by `user_id` |
| `dismissed_suggestions` | User-dismissed B4 weather/time recommendations | PK `(user_id, suggestion_key)` |

## Key Engineering Trade-offs

| Decision | Chosen Approach | Trade-off |
|---|---|---|
| **Database runtime** | Node 22 built-in `node:sqlite` + `schema.postgres.sql` DDL | Zero-config local runs, instant CI, zero native C++ builds; Render free-tier disk is ephemeral (auto-reseeds official dataset on boot). Production multi-instance deploys should swap to managed Postgres. |
| **MCP transport** | Stateless Streamable HTTP (`sessionIdGenerator: undefined`) | Works seamlessly across horizontal restarts, MCP Inspector, and automated evaluators without sticky sessions; per-turn state lives in DB/conversation store. |
| **Agent planner** | Deterministic MCP planner with optional OpenAI tool-calling | `$0` cost, ~4 ms latency, predictable `40/40` evals, zero hallucinations; less flexible on unusual phrasing unless `OPENAI_API_KEY` is configured. |
| **Auth model** | Immediate `POST /api/eval/token` + optional `signup`/`login` | Keeps automated evaluator and incognito demo friction-free while still supporting standard `scrypt`-hashed accounts. |
| **Confirmation protocol** | Server-side SHA-256 `cart_hash` + `BEGIN IMMEDIATE` atomic claim | Prevents LLM bypass, prompt-injection pre-approval, replay, expiry, cart tampering, cross-user misuse, and double-checkout race conditions. |
