# Twiggy Genie — Requirements Mapping

| ID | Requirement | Implementation | Status |
|---|---|---|---|
| **M1** | `POST /api/eval/token` creating fresh user with `diet` (`veg\|jain\|eggetarian\|nonveg`), `allergens`, `city`, `budget` and hashed bearer token; user isolation | `apps/api/src/routes/eval.ts`, `apps/api/src/middleware/auth.ts`, `packages/database` | Planned |
| **M2** | Restaurants, menu, dish search, cart CRUD, fees/total calculation, distance+prep ETA, closed restaurant rejection, order placement, lifecycle (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`), cancellation | `apps/api/src/routes/commerce.ts`, `packages/database/src/commerce-service.ts`, `packages/shared/src/pricing.ts` | Planned |
| **M3** | Official MCP TypeScript SDK Streamable HTTP `/mcp` with bearer auth and exact 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` | `packages/mcp-server/src/index.ts`, `apps/api/src/index.ts` | Planned |
| **M3-SEC** | Single-use, expiring, user+cart-hash-bound confirmation ID from `preview_order` required by `place_order` inside atomic transaction | `packages/database/src/commerce-service.ts` | Planned |
| **M4** | Genie AI agent executing strictly through the 8 MCP tools with multi-turn state, clarification, preview-before-place, explicit confirmation | `packages/agent/src/index.ts`, `apps/api/src/routes/chat.ts` | Planned |
| **M5** | Server-enforced diet (`veg/jain/eggetarian/nonveg`), allergen blocking (fail-closed on unknown), budget enforcement, >₹2,000 re-confirmation, prompt-injection neutralization (R007, R023, R041, R058, R077, R096, R111, R118) | `packages/shared/src/guardrails.ts`, `packages/database/src/commerce-service.ts`, `packages/agent/src/index.ts` | Planned |
| **M6** | Evaluation framework running all 40 official intents + adversarial/bonus scenarios, exporting JSON & Markdown reports | `evals/runner.ts`, `evals/metrics.ts`, `evals/report.ts` | Planned |
| **G1** | Full responsive Next.js web app: landing, Genie chat, conversation history, restaurant discovery, menu, dish cards, cart, preview/confirm, tracking, preferences | `apps/web/` | Planned |
| **B1** | Voice ordering (mic STT, TTS, mute, Hindi/English, editable transcript, explicit confirmation required) | `apps/web/src/components/VoiceControls.tsx` | Planned |
| **B2** | Hinglish, Roman Hindi & Devanagari Hindi conversational support + 30+ test suite | `packages/shared/src/hinglish.ts`, `tests/hinglish.test.ts` | Planned |
| **B3** | Group ordering with shareable secure links, participant isolation, per-participant subtotals, lock, preview, confirm, place | `packages/database/src/group-service.ts`, `apps/api/src/routes/groups.ts`, `apps/web/src/app/group/[token]/page.tsx` | Planned |
| **B4** | Time-of-day & weather-based contextual recommendations with real weather provider (Open-Meteo/OpenWeather) + graceful fallback | `packages/shared/src/recommendations.ts`, `apps/api/src/routes/recommendations.ts` | Planned |
