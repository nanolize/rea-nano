import { z } from "zod";

import type { AnalysisParameterLimit } from "./analysisSettings.js";

/**
 * One caller-selected per-call budget. The same object builds the input
 * schema and the refusal's limit, so the reported range is the accepted one.
 */
export interface ParameterBudget {
  readonly minimum: number;
  readonly maximum: number;
  readonly default_value: number;
  readonly unit: AnalysisParameterLimit["unit"];
}

export function parameterBudgetSchema(budget: ParameterBudget) {
  const { minimum, maximum, default_value } = budget;
  return z.number().int().min(minimum).max(maximum).default(default_value);
}

export function parameterBudgetLimit(
  parameter: string,
  budget: ParameterBudget,
  effectiveValue: number,
): AnalysisParameterLimit {
  const { unit, minimum, maximum, default_value } = budget;
  return {
    control_kind: "parameter",
    parameter,
    effective_value: effectiveValue,
    unit,
    minimum,
    maximum,
    default_value,
    applies_at: "next_call",
  };
}

export function parameterBudgetLimitFor<Key extends string>(
  budgets: Readonly<Record<Key, ParameterBudget>>,
): (parameter: Key, effectiveValue: number) => AnalysisParameterLimit {
  return (parameter, effectiveValue) =>
    parameterBudgetLimit(parameter, budgets[parameter], effectiveValue);
}
