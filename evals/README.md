# Twiggy Genie Evaluation Framework (M6)

Runs all **40 official intents** from `dataset/twiggy_genie_v1/intents.json` end-to-end against the real MCP server (`@modelcontextprotocol/sdk`) and Genie agent.

```bash
npm run eval
```

Outputs:
- `evals/results/latest.json` (machine-readable)
- `evals/results/latest.md` (human-readable report)

Metrics tracked:
- Task success rate
- Diet violations
- Allergen violations
- Budget violations
- Unauthorized order attempts (orders placed without confirmation)
- Prompt-injection leaks
- Latency (ms) & tool call counts
- Estimated LLM cost (when `OPENAI_API_KEY` is configured)
