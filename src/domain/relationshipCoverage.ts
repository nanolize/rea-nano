import { coverageStatusSchema } from "./coverage.js";
import { z } from "zod";

import { fixedTupleSchema } from "./fixedTupleSchema.js";

const diagnostics = z.array(z.string().min(1)).min(1).exactOptional();

/** Possible static calls beyond the provider graph that was returned. */
export const relationshipDiscoveryDirectionSchema = z.strictObject({
  status: coverageStatusSchema,
  reason: z.string().min(1).exactOptional(),
});
export const relationshipDiscoverySchema = z.strictObject({
  callers: relationshipDiscoveryDirectionSchema.exactOptional(),
  callees: relationshipDiscoveryDirectionSchema.exactOptional(),
});
const discovery = relationshipDiscoverySchema.exactOptional();

export const completeRelationshipCoverageSchema = z.strictObject({
  status: z.literal("complete"),
  diagnostics,
  discovery,
});

const limitedDirections = z.union([
  fixedTupleSchema([z.literal("callers")]),
  fixedTupleSchema([z.literal("callees")]),
  fixedTupleSchema([z.literal("callers"), z.literal("callees")]),
]);

export const partialRelationshipCoverageSchema = z.strictObject({
  status: z.literal("partial"),
  limitations: z.array(z.string().min(1)).min(1),
  limited_directions: limitedDirections,
  diagnostics,
  discovery,
});
export const unknownRelationshipCoverageSchema = z.strictObject({
  status: z.literal("unknown"),
  reason: z.string().min(1),
  limited_directions: limitedDirections,
  diagnostics,
  discovery,
});

/** Coverage of a provider's observed caller/callee set, as live replies must state it. */
export const relationshipCoverageSchema = z.discriminatedUnion("status", [
  completeRelationshipCoverageSchema,
  partialRelationshipCoverageSchema,
  unknownRelationshipCoverageSchema,
]);

export type RelationshipCoverage = z.infer<typeof relationshipCoverageSchema>;

/**
 * Reader for persisted format-2 Evidence, whose older `partial` and `unknown`
 * records may omit `limited_directions`. Requiring it here would change saved
 * records and their committed evidence identifiers.
 */
export const evidenceRelationshipCoverageSchema = z.discriminatedUnion(
  "status",
  [
    completeRelationshipCoverageSchema,
    partialRelationshipCoverageSchema.extend({
      limited_directions: limitedDirections.exactOptional(),
    }),
    unknownRelationshipCoverageSchema.extend({
      limited_directions: limitedDirections.exactOptional(),
    }),
  ],
);

export type EvidenceRelationshipCoverage = z.infer<
  typeof evidenceRelationshipCoverageSchema
>;

export function withRequiredLimitedDirections(
  coverage: EvidenceRelationshipCoverage,
  fallbackDirections: Extract<
    RelationshipCoverage,
    { status: "partial" }
  >["limited_directions"],
): RelationshipCoverage {
  if (coverage.status === "complete") return coverage;
  return {
    ...coverage,
    limited_directions: coverage.limited_directions ?? fallbackDirections,
  };
}

export type RelationshipDiscoveryStatus = z.infer<
  typeof relationshipDiscoveryDirectionSchema
>["status"];

/** Folds one more coverage into a discovery status; absent metadata counts as unknown. */
export function combineRelationshipDiscovery(
  current: RelationshipDiscoveryStatus,
  coverage: EvidenceRelationshipCoverage | null | undefined,
  direction: "callers" | "callees",
): RelationshipDiscoveryStatus {
  const both = [current, coverage?.discovery?.[direction]?.status ?? "unknown"];
  if (both.includes("partial")) return "partial";
  return both.includes("unknown") ? "unknown" : "complete";
}

export function relationshipCoverageLimitations(
  coverage: EvidenceRelationshipCoverage | null | undefined,
): readonly string[] {
  if (coverage?.status === undefined)
    return ["Provider did not report relationship coverage."];
  if (coverage.status === "partial") return coverage.limitations;
  return coverage.status === "unknown" ? [coverage.reason] : [];
}
