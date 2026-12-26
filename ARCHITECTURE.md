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
