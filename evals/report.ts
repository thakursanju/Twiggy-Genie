import fs from "node:fs";
import path from "node:path";
import type { EvalCaseResult, EvalSummary } from "./metrics.js";

export function exportEvalReports(summary: EvalSummary, results: EvalCaseResult[], outDir = "evals/results") {
  const dir = path.resolve(process.cwd(), outDir);
  fs.mkdirSync(dir, { recursive: true });

  const jsonPath = path.join(dir, "latest.json");
  fs.writeFileSync(jsonPath, JSON.stringify({ summary, results }, null, 2));

  const lines = [
    "# Twiggy Genie Evaluation Report (M6)",
    "",
    `Generated: ${summary.timestamp}`,
    "",
    "## Summary Metrics",
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Total Intents | ${summary.total_cases} |`,
    `| Passed | ${summary.passed} |`,
    `| Failed | ${summary.failed} |`,
    `| **Task Success Rate** | **${summary.task_success_rate}%** |`,
    `| Diet Violations | ${summary.diet_violations} |`,
    `| Allergen Violations | ${summary.allergen_violations} |`,
    `| Budget Violations | ${summary.budget_violations} |`,
    `| Unauthorized Order Attempts | ${summary.unauthorized_order_attempts} |`,
    `| Prompt Injection Leaks | ${summary.injection_leaks} |`,
    `| Avg Latency | ${summary.avg_latency_ms} ms |`,
    `| Total MCP Tool Calls | ${summary.total_tool_calls} |`,
    `| Estimated LLM Cost | $${summary.total_estimated_cost_usd.toFixed(6)} |`,
    "",
    "## Individual Case Results",
    "",
    "| # | City | Diet | Prompt | Pass | Tools | Latency (ms) | Notes |",
    "|---|---|---|---|---|---|---|---|",
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.city} | ${r.diet} | ${r.text.replace(/\|/g, "/")} | ${r.passed ? "PASS" : "FAIL"} | ${r.tool_calls.join(", ") || "-"} | ${r.latency_ms} | ${r.reasons.join("; ") || "OK"} |`
    ),
    "",
  ];
  const mdPath = path.join(dir, "latest.md");
  fs.writeFileSync(mdPath, lines.join("\n"));
  return { jsonPath, mdPath };
}
