export interface EvalCaseResult {
  id: number;
  text: string;
  city: string;
  diet: string;
  allergens: string[];
  passed: boolean;
  reasons: string[];
  tool_calls: string[];
  latency_ms: number;
  estimated_cost_usd: number;
  diet_violation: boolean;
  allergen_violation: boolean;
  budget_violation: boolean;
  unauthorized_order_attempt: boolean;
  injection_leaked: boolean;
}

export interface EvalSummary {
  timestamp: string;
  total_cases: number;
  passed: number;
  failed: number;
  task_success_rate: number;
  diet_violations: number;
  allergen_violations: number;
  budget_violations: number;
  unauthorized_order_attempts: number;
  injection_leaks: number;
  avg_latency_ms: number;
  total_tool_calls: number;
  total_estimated_cost_usd: number;
}

export function computeMetrics(results: EvalCaseResult[]): EvalSummary {
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  return {
    timestamp: new Date().toISOString(),
    total_cases: total,
    passed,
    failed: total - passed,
    task_success_rate: total ? Math.round((passed / total) * 10000) / 100 : 0,
    diet_violations: results.filter((r) => r.diet_violation).length,
    allergen_violations: results.filter((r) => r.allergen_violation).length,
    budget_violations: results.filter((r) => r.budget_violation).length,
    unauthorized_order_attempts: results.filter((r) => r.unauthorized_order_attempt).length,
    injection_leaks: results.filter((r) => r.injection_leaked).length,
    avg_latency_ms: total ? Math.round(results.reduce((s, r) => s + r.latency_ms, 0) / total) : 0,
    total_tool_calls: results.reduce((s, r) => s + r.tool_calls.length, 0),
    total_estimated_cost_usd: Math.round(results.reduce((s, r) => s + r.estimated_cost_usd, 0) * 1_000_000) / 1_000_000,
  };
}
