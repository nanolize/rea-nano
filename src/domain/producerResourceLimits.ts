import { z } from "zod";
import { timerDurationMsSchema } from "./analysisResourceLimits.js";
import type { AnalysisParameterLimit } from "./analysisSettings.js";

/** Per-call budgets of an owned producer; each adapter advertises only the fields it consumes. */
export const producerResourceLimitsSchema = z.strictObject({
  input_bytes: z.int().positive().optional(),
  output_bytes: z.int().positive().optional(),
  diagnostic_bytes: z.int().positive().optional(),
  command_timeout_ms: timerDurationMsSchema.optional(),
  address_space_bytes: z.int().positive().optional(),
  file_bytes: z.int().positive().optional(),
  cpu_seconds: z.int().positive().optional(),
});

export const BOUNDED_PRODUCER_LIMITS = {
  input_bytes: 32 * 1024 * 1024,
  output_bytes: 4 * 1024 * 1024,
  command_timeout_ms: 30_000,
  address_space_bytes: 1024 * 1024 * 1024,
  file_bytes: 64 * 1024 * 1024,
  cpu_seconds: 30,
} as const;

export type ProducerResourceLimits = z.output<
  typeof producerResourceLimitsSchema
>;

export function resolveProducerLimits<
  Defaults extends Partial<Record<keyof ProducerResourceLimits, number>>,
>(
  defaults: Defaults,
  selected: ProducerResourceLimits | undefined,
): { readonly [Key in keyof Defaults]: number } {
  const resolved: { [field: string]: number | undefined } = {};
  for (const [field, fallback] of Object.entries(defaults))
    resolved[field] =
      selected?.[field as keyof ProducerResourceLimits] ?? fallback;
  return resolved as { readonly [Key in keyof Defaults]: number };
}

/** The per-call control of one exhausted budget, named `producer_limits.<field>`. */
export function producerLimitControl(
  field: Exclude<keyof ProducerResourceLimits, "command_timeout_ms">,
  effectiveValue: number,
  defaultValue: number,
): AnalysisParameterLimit {
  return {
    control_kind: "parameter",
    parameter: `producer_limits.${field}`,
    effective_value: effectiveValue,
    unit: field === "cpu_seconds" ? "seconds" : "bytes",
    minimum: 1,
    maximum: Number.MAX_SAFE_INTEGER,
    default_value: defaultValue,
    applies_at: "next_call",
  };
}

/** For producers whose output is combined, which have no diagnostic capture control. */
export const boundedProducerLimitsSchema = producerResourceLimitsSchema
  .omit({ diagnostic_bytes: true })
  .optional()
  .describe(
    "Per-call producer limits in bytes, CPU seconds and wall-clock milliseconds. Omitted fields preserve defaults (32 MiB input, 4 MiB combined output, 30000 ms command, 1 GiB address space, 64 MiB per file, 30 CPU seconds); changes apply on the next call without restart. Tighter inherited OS limits remain enforced. These controls do not raise parser, protocol or transport limits.",
  );

/** The accepted policy with effective native ceilings; an inherited limit may be zero. */
export const boundedProducerLimitsResultSchema = producerResourceLimitsSchema
  .omit({ diagnostic_bytes: true })
  .required()
  .extend({
    address_space_bytes: z.int().nonnegative(),
    file_bytes: z.int().nonnegative(),
    cpu_seconds: z.int().nonnegative(),
  });
