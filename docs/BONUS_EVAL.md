# Twiggy Genie — Bonus Features Evaluation Report (B1–B4)

| Feature | Status | Implementation | Verification |
|---|---|---|---|
| **B1. Voice Ordering** | Implemented | `apps/web/src/components/VoiceControls.tsx` (Web Speech API STT + SpeechSynthesis TTS, `en-IN`/`hi-IN`, editable transcript, mute toggle, permission & error handling, explicit confirmation required) | Manual browser demo + UI build check (never auto-places order from voice) |
| **B2. Hinglish & Multilingual** | Implemented | `packages/shared/src/hinglish.ts` (English, Hinglish, Roman Hindi, Devanagari Hindi parsing, dish preservation, ambiguous qty detection, style-matched replies) | **33/33** Hinglish/Hindi parser tests in `tests/hinglish-guardrails.test.ts` |
| **B3. Group Ordering** | Implemented | `packages/database/src/group-service.ts`, `apps/api/src/app.ts` (`/api/groups/*`), `apps/web/src/app/group/[token]/page.tsx` (secure invite tokens, participant isolation, per-member subtotals, close -> preview -> confirm -> place) | End-to-end integration test in `tests/api-mcp.test.ts` (host/guest add, cross-member delete blocked with 403, checkout succeeds) |
| **B4. Time & Weather Recommendations** | Implemented | `packages/shared/src/recommendations.ts` (`Open-Meteo` / `OpenWeather` + non-fabricated fallback), `apps/api/src/app.ts` (`/api/recommendations`, `/api/recommendations/dismiss`), banner in `apps/web/src/app/page.tsx` | Unit tests for rainy/cold/hot + integration test verifying Jain safety & graceful `fallback` source |

## Known Limitations
- Web Speech API STT relies on browser support (Chrome/Edge provide best `en-IN` and `hi-IN` recognition).
- Live Open-Meteo weather requires outbound internet; offline environments automatically fall back to IST time-of-day recommendations without fabricating weather conditions.
