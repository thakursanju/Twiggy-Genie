# Twiggy Genie — Implementation Plan

- [x] **Step 1:** Download & inspect official dataset (`120` restaurants, `3,000` dishes, `40` intents), docs, monorepo scaffold.
- [ ] **Step 2:** `packages/shared` — Types, Zod schemas, dietary/allergen/budget/injection guardrails, distance ETA, pricing, Hinglish/Hindi NLP parser, contextual recommendations engine.
- [ ] **Step 3:** `packages/database` — Zero-config SQLite (`node:sqlite`) + PostgreSQL DDL (`schema.postgres.sql`), idempotent importer (`scripts/import-dataset.ts`) & validator (`scripts/validate-dataset.ts`), transactional commerce & group services.
- [ ] **Step 4:** `apps/api` — `POST /api/eval/token` (M1), bearer auth, user isolation, full commerce REST API (M2), rate limiting, health check.
- [ ] **Step 5:** `packages/mcp-server` — Official `@modelcontextprotocol/sdk` Streamable HTTP server mounted at `/mcp` with all 8 exact tools (M3).
- [ ] **Step 6:** `packages/agent` — Genie AI multi-turn agent strictly calling MCP tools, optional LLM provider (OpenAI/Gemini) + deterministic Hinglish/English fallback engine (M4, M5, B2).
- [ ] **Step 7:** Group ordering APIs (B3) + time/weather recommendation API (B4).
- [ ] **Step 8:** `apps/web` — Polished Next.js + Tailwind CSS app with chat, tool trace, voice STT/TTS (B1), Hinglish switch (B2), discovery/menu/cart/preview/tracking, group order page (B3), contextual suggestions banner (B4).
- [ ] **Step 9:** Comprehensive Vitest suite (auth, isolation, diet, allergen, confirmation replay/expiry/tamper/concurrency, MCP tools, prompt injections, Hinglish 30+ cases, group ordering, recommendations) + `evals/` framework running all 40 official intents (M6).
- [ ] **Step 10:** Verify lint, typecheck, test, build, evals; finalize README, deployment configs (Dockerfile, railway/render/vercel hints), and push.
