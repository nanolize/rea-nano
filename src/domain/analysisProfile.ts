import { z } from "zod";

import { digestCanonicalValue } from "./canonicalDigest.js";
import { jsonObjectSchema, type JsonValue } from "./jsonValue.js";
import { digestSchema } from "./digests.js";

export const committedProviderSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
});

const unsignedAnalysisProfileSchema = z.strictObject({
  provider: committedProviderSchema,
  parameters: jsonObjectSchema,
});

const profileDigest = (
  profile: z.infer<typeof unsignedAnalysisProfileSchema>,
): string => digestCanonicalValue(profile, "Analysis profile");

export const analysisProfileSchema = unsignedAnalysisProfileSchema
  .extend({ digest: digestSchema })
  .superRefine(({ digest, ...unsigned }, context) => {
    if (profileDigest(unsigned) !== digest)
      context.addIssue({
        code: "custom",
        path: ["digest"],
        message: "Analysis profile digest does not match its parameters",
      });
  });

export type CommittedProviderIdentity = z.infer<typeof committedProviderSchema>;
export type AnalysisProfileCommitment = z.infer<typeof analysisProfileSchema>;

export function createAnalysisProfile(
  provider: CommittedProviderIdentity,
  parameters: Readonly<Record<string, JsonValue>>,
): AnalysisProfileCommitment {
  const { id, name, version } = provider;
  const unsigned = unsignedAnalysisProfileSchema.parse({
    provider: { id, name, version },
    parameters,
  });
  return analysisProfileSchema.parse({
    ...unsigned,
    digest: profileDigest(unsigned),
  });
}

type ProviderIdentity = Readonly<{
  id: string;
  name: string;
  version: string | null;
}>;

/** Exact identity; a null version (unknown in old Evidence) equals only null. */
export function committedProvidersEqual(
  left: ProviderIdentity,
  right: ProviderIdentity,
): boolean {
  return (
    left.id === right.id &&
    left.name === right.name &&
    left.version === right.version
  );
}

export function analysisProfilesEqual(
  left: AnalysisProfileCommitment,
  right: AnalysisProfileCommitment,
): boolean {
  return (
    left.digest === right.digest &&
    committedProvidersEqual(left.provider, right.provider)
  );
}
