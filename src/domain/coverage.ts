import { z } from "zod";

/**
 * How much of an examined universe a producer covered. `partial` records a
 * known gap, `unknown` that the producer could not tell; an absent report is
 * `unknown`, never `complete`.
 */
export const coverageStatusSchema = z.enum(["complete", "partial", "unknown"]);
export type CoverageStatus = z.infer<typeof coverageStatusSchema>;

export const knownCoverageStatusSchema = coverageStatusSchema.exclude([
  "unknown",
]);
export type KnownCoverageStatus = z.infer<typeof knownCoverageStatusSchema>;

export const completeOrUnknownCoverageSchema = coverageStatusSchema.exclude([
  "partial",
]);

/** Coverage of a result from that of its inputs: unknown wins, then partial. */
export function joinCoverageStatus(
  parts: readonly [CoverageStatus, ...CoverageStatus[]],
): CoverageStatus {
  for (const status of ["unknown", "partial"] as const)
    if (parts.includes(status)) return status;
  return "complete";
}
