import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import {
  analysisProfileSchema,
  type AnalysisProfileCommitment,
} from "./analysisProfile.js";
import type { BinaryArchitecture, BinaryTarget } from "./binaryTargetTypes.js";
import { digestCanonicalValue } from "./canonicalDigest.js";
import { canonicalJsonDigestSteps } from "./canonicalJsonDigestSteps.js";
import { digestSchema, prefixedDigestSchema } from "./digests.js";
import {
  EVIDENCE_FORMAT_REVISION,
  admitEvidenceRecordFormat,
  evidenceFormatSchema,
} from "./evidenceFormat.js";
import { withEvidenceSubjectDeclaration } from "./evidenceSubject.js";
import {
  canBorrowParsedJsonSnapshot,
  freezeJsonSnapshot,
  freezeOwnedJsonTreeSnapshot,
  immutableJsonSnapshotMember,
  isImmutableJsonSnapshot,
} from "./immutableJson.js";
import {
  detachedJsonObjectSchema,
  detachedJsonValueSchema,
  jsonObjectSchema,
  jsonValueSchema,
  jsonValueValidationIssue,
  jsonValueValidationSteps,
  type JsonValue,
} from "./jsonValue.js";
import { nulFreeStringSchema } from "./localPath.js";
import {
  evidenceRelationshipCoverageSchema,
  type EvidenceRelationshipCoverage,
} from "./relationshipCoverage.js";
import {
  binaryTargetIdentity,
  directoryTargetIdentitySchema,
  fileTargetSelectionSchema,
  nonFileTargetIdentitySchema,
  sameTargetIdentity,
  sessionTargetIdentitySchema,
  unknownTargetIdentitySchema,
  type DirectoryTargetIdentity,
  type FileTargetIdentity,
  type FileTargetSelection,
  type NonFileTargetIdentity,
  type TargetIdentity,
} from "./targetIdentity.js";

/** Predicate of an ordinary provider analysis observation. */
export const ANALYSIS_EVIDENCE_PREDICATE = "rea.analysis";

const text = z.string().min(1);
const evidenceIdSchema = prefixedDigestSchema("ev");

export const providerSchema = z.strictObject({
  id: text,
  name: text,
  version: z.string().nullable(),
});

/** The formats whose identity may carry each kind of selection. */
const SELECTION_FORMATS: Readonly<
  Record<FileTargetSelection["kind"], readonly string[]>
> = {
  "entry-point": ["raw-binary", "gamecube-dol"],
  "esp-flash": ["esp-flash-image"],
  "universal-slice": ["mach-o-universal"],
};

const fileIdentitySchema = withEvidenceSubjectDeclaration(
  z.strictObject({
    kind: z.literal("file"),
    sha256: digestSchema,
    selection: fileTargetSelectionSchema.nullable(),
  }),
).superRefine(({ selection, format }, context) => {
  if (selection !== null && !SELECTION_FORMATS[selection.kind].includes(format))
    context.addIssue({
      code: "custom",
      path: ["selection"],
      message: `A ${selection.kind} selection does not apply to format ${format}`,
    });
});

/** Beside the committed identity, a local subject carries display facts. */
const displayFacts = { name: text, local_path: nulFreeStringSchema };
const fileSubjectSchema = z.strictObject({
  identity: fileIdentitySchema,
  ...displayFacts,
});
const directorySubjectSchema = z.strictObject({
  identity: directoryTargetIdentitySchema,
  ...displayFacts,
});

export const evidenceSubjectSchema = z.union([
  fileSubjectSchema,
  directorySubjectSchema,
  // A URL, process, session or unknown target names no local path.
  z.strictObject({
    identity: z.discriminatedUnion("kind", [
      nonFileTargetIdentitySchema,
      // A session's launch file is validated like a file subject.
      sessionTargetIdentitySchema.extend({
        target: z.discriminatedUnion("kind", [
          fileIdentitySchema,
          unknownTargetIdentitySchema,
        ]),
      }),
    ]),
    name: z.null(),
    local_path: z.null(),
  }),
]);

const fileOffset = z.int().min(0);

export const evidenceLocationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("address"), address: text }),
  z.strictObject({ kind: z.literal("address-range"), start: text, end: text }),
  z.strictObject({ kind: z.literal("artifact-path"), path: text }),
  z.strictObject({ kind: z.literal("file-offset"), offset: fileOffset }),
  z.strictObject({
    kind: z.literal("file-offset-range"),
    start: fileOffset,
    end: fileOffset,
  }),
]);

export const evidenceAuthoritySchema = z.enum([
  "shipped-artifact",
  "controlled-replay",
  "historical-reference",
  "external-service",
  "analyst-inference",
]);

const executionEnvironmentSchema = z.strictObject({
  id: text,
  platform: text,
  architecture: text,
  isolation: z.enum(["none", "process", "container", "virtual-machine"]),
});

/** How the recording session came by its provider; not part of the Evidence ID. */
const providerSelectionSchema = z
  .strictObject({
    selection_source: z.enum([
      "request",
      "environment",
      "auto-single-candidate",
    ]),
    candidates: z
      .array(
        z.strictObject({
          provider: providerSchema,
          selected: z.boolean(),
          availability: z.enum(["available", "unavailable", "unknown"]),
          target_support: z.enum(["supported", "unsupported", "unknown"]),
          rejection_codes: z.array(text),
        }),
      )
      // No member names the selected provider, so exactly one candidate must
      // claim it, and a session only ever binds an available, supported one.
      .refine(
        (candidates) => {
          const chosen = candidates.filter(({ selected }) => selected);
          return (
            chosen.length === 1 &&
            chosen.every(
              (candidate) =>
                candidate.availability === "available" &&
                candidate.target_support === "supported" &&
                candidate.rejection_codes.length === 0,
            )
          );
        },
        {
          error:
            "provider selection must mark exactly one available, supported candidate selected",
        },
      ),
  })
  .describe(
    "Selected-session provider provenance; excluded from Evidence semantic identity.",
  );
export type ProviderSelectionProvenance = z.infer<
  typeof providerSelectionSchema
>;

const callerInputPathsSchema = z.record(
  nulFreeStringSchema,
  z.union([nulFreeStringSchema, z.array(nulFreeStringSchema)]),
);
/** Auxiliary paths the caller selected, by argument name; repeats keep their order. */
export type CallerInputPaths = Readonly<
  Record<string, string | readonly string[]>
>;

const recordSchema = z.strictObject({
  evidence_id: evidenceIdSchema,
  evidence_format: evidenceFormatSchema,
  subject: evidenceSubjectSchema,
  provider: providerSchema,
  analysis_profile: analysisProfileSchema.nullable(),
  predicate_type: text,
  operation: text,
  parameters: jsonObjectSchema,
  caller_input_path: nulFreeStringSchema
    .exactOptional()
    .describe("Verbatim direct-request path; not part of semantic identity."),
  caller_input_paths: callerInputPathsSchema
    .exactOptional()
    .describe(
      "Verbatim auxiliary input paths keyed by argument name; repeated selections retain their order. Caller assertions are outside semantic identity.",
    ),
  provider_selection: providerSelectionSchema
    .exactOptional()
    .describe(
      "Provider selection provenance of the recording session; absent on older records and outside semantic identity.",
    ),
  raw_result: jsonValueSchema.nullable(),
  normalized_result: jsonValueSchema,
  confidence: z.enum(["observed", "derived", "inferred"]),
  authority: evidenceAuthoritySchema,
  environment: executionEnvironmentSchema.nullable(),
  limitations: z.array(z.string()),
  relationship_coverage: evidenceRelationshipCoverageSchema.nullable(),
  locations: z.array(evidenceLocationSchema),
  evidence_links: z.array(evidenceIdSchema),
});

type EvidenceRecord = z.infer<typeof recordSchema>;

/** A reported analysis profile must name the provider of the observation. */
export const validateAnalysisProfileProvider = (
  {
    analysis_profile: profile,
    provider,
  }: Pick<EvidenceRecord, "analysis_profile" | "provider">,
  context: z.RefinementCtx,
): void => {
  if (
    profile !== null &&
    (["id", "name", "version"] as const).some(
      (member) => profile.provider[member] !== provider[member],
    )
  )
    context.addIssue({
      code: "custom",
      path: ["analysis_profile", "provider"],
      message: "Analysis profile provider does not match Evidence provider",
    });
};

/** One successful public observation; the ID is checked by `parseEvidence`, not here. */
export const evidenceSchema = recordSchema.superRefine(
  validateAnalysisProfileProvider,
);

/** `evidenceSchema` whose JSON payloads are mutable copies, for caller exports. */
export const detachedEvidenceSchema = recordSchema
  .safeExtend({
    parameters: detachedJsonObjectSchema,
    raw_result: detachedJsonValueSchema.nullable(),
    normalized_result: detachedJsonValueSchema,
  })
  .superRefine(validateAnalysisProfileProvider);

export type Evidence<Result extends JsonValue = JsonValue> = EvidenceRecord & {
  readonly normalized_result: Result;
};
export type EvidenceLocation = z.infer<typeof evidenceLocationSchema>;
export type EvidenceAuthority = z.infer<typeof evidenceAuthoritySchema>;
export type EvidenceProvider = Readonly<z.output<typeof providerSchema>>;

type Subject = Evidence["subject"];
type FileSubject = z.infer<typeof fileSubjectSchema>;
type LocalSubject = FileSubject | z.infer<typeof directorySubjectSchema>;
/** Any holder of an Evidence subject; a partial record has none. */
type SubjectHolder = { readonly subject?: Subject | undefined };

/** The algorithm and version of the tree digest that names a directory subject. */
export type DirectoryTreeAlgorithm = Pick<
  DirectoryTargetIdentity,
  "algorithm" | "version"
>;

/** A local file or directory a producer names as an Evidence subject. */
export interface EvidenceSubjectTarget {
  readonly path: string;
  /** The file's SHA-256, or the directory's complete tree digest. */
  readonly sha256: string;
  readonly format: FileSubject["identity"]["format"];
  readonly architecture?: BinaryArchitecture;
  /**
   * What the observation selected inside the bytes; null and absent both
   * select nothing, except that a session binds an absent selection of its
   * open target's bytes to that target's selection.
   */
  readonly selection?: FileTargetSelection | null;
  /** Present only for a directory, whose `format` is then `directory`. */
  readonly tree?: DirectoryTreeAlgorithm;
  /** Display name to keep; defaults to the path's base name. */
  readonly name?: string;
}

export type EvidenceSubjectInput =
  | EvidenceSubjectTarget
  | BinaryTarget
  | NonFileTargetIdentity;

export interface EvidenceObservationInput {
  /** Defaults to `ANALYSIS_EVIDENCE_PREDICATE`. */
  readonly predicateType?: string;
  readonly operation: string;
  readonly parameters: unknown;
  readonly result: unknown;
  readonly analysisProfile?: AnalysisProfileCommitment;
  readonly rawResult?: unknown;
  /** Defaults to "observed". */
  readonly confidence?: EvidenceRecord["confidence"];
  /** Defaults to "shipped-artifact", or "analyst-inference" for an unknown target. */
  readonly authority?: EvidenceAuthority;
  readonly environment?: EvidenceRecord["environment"];
  readonly limitations?: readonly string[];
  readonly relationshipCoverage?: EvidenceRelationshipCoverage;
  readonly locations?: readonly EvidenceLocation[];
  readonly evidenceLinks?: readonly string[];
}

/** An observation whose payloads are already JSON. */
export interface EvidenceObservation extends EvidenceObservationInput {
  readonly parameters: Readonly<Record<string, JsonValue>>;
  readonly result: JsonValue;
  readonly rawResult?: JsonValue;
}

export interface EvidenceCreationOptions {
  /** Seal the created record. */
  readonly immutable?: boolean;
  /** Its selected spelling is recorded only when this target is the subject. */
  readonly callerTarget?: BinaryTarget | null | undefined;
}

const isFileSubject = (subject: Subject | undefined): subject is FileSubject =>
  subject?.identity.kind === "file";

const isLocalSubject = (
  subject: Subject | undefined,
): subject is LocalSubject =>
  subject?.identity.kind === "file" || subject?.identity.kind === "directory";

/** The file or directory a subject names, as input for a derived observation. */
export const evidenceSubjectTarget = (
  subject: Subject | undefined,
): EvidenceSubjectTarget | undefined => {
  if (!isLocalSubject(subject)) return undefined;
  const { identity, name, local_path: path } = subject;
  const { sha256 } = identity;
  if (identity.kind === "directory") {
    const { algorithm, version } = identity;
    return {
      path,
      sha256,
      format: "directory",
      tree: { algorithm, version },
      name,
    };
  }
  const { format, architecture, selection } = identity;
  return {
    path,
    sha256,
    format,
    name,
    ...(architecture === null ? {} : { architecture }),
    ...(selection === null ? {} : { selection }),
  };
};

/** The same subject as input for a derived observation. */
export const evidenceSubjectInput = (subject: Subject): EvidenceSubjectInput =>
  evidenceSubjectTarget(subject) ?? (subject.identity as NonFileTargetIdentity);

export const evidenceSubjectTargetIdentity = (
  target: EvidenceSubjectTarget | BinaryTarget,
): FileTargetIdentity | DirectoryTargetIdentity => {
  if ("kind" in target) return binaryTargetIdentity(target);
  const { sha256, format, architecture, selection = null, tree } = target;
  if (tree === undefined)
    return {
      kind: "file",
      sha256,
      format,
      architecture: architecture ?? null,
      selection,
    };
  if (
    format !== "directory" ||
    architecture !== undefined ||
    selection !== null
  )
    throw new TypeError(
      "A directory subject names only its tree digest; it has no format other than directory, architecture or selection",
    );
  return {
    kind: "directory",
    algorithm: tree.algorithm,
    version: tree.version,
    sha256,
  };
};

/** `subject` at `target`'s path when both name the same identity. */
export const rebindEvidenceSubjectTargetPath = (
  subject: EvidenceSubjectTarget,
  target: EvidenceSubjectTarget | BinaryTarget,
): EvidenceSubjectTarget =>
  sameTargetIdentity(
    evidenceSubjectTargetIdentity(subject),
    evidenceSubjectTargetIdentity(target),
  )
    ? { ...subject, path: target.path }
    : subject;

const displayName = (path: string): string => basename(path) || "artifact";

/** Build and validate the persisted subject for a producer's target. */
export const evidenceSubject = (target: EvidenceSubjectInput): Subject =>
  evidenceSubjectSchema.parse(
    "path" in target
      ? {
          identity: evidenceSubjectTargetIdentity(target),
          name:
            ("name" in target ? target.name : undefined) ??
            displayName(target.path),
          local_path: target.path,
        }
      : { identity: target, name: null, local_path: null },
  );

/** The identity a record commits to; null only for a partial record. */
export const evidenceTargetIdentity = (
  evidence: SubjectHolder,
): TargetIdentity | null => evidence.subject?.identity ?? null;

export const evidenceLocalTarget = (
  evidence: SubjectHolder,
): FileTargetIdentity | DirectoryTargetIdentity | undefined => {
  const identity = evidenceTargetIdentity(evidence);
  return identity?.kind === "file" || identity?.kind === "directory"
    ? identity
    : undefined;
};

export const evidenceFileTarget = (
  evidence: SubjectHolder,
): FileTargetIdentity | undefined => {
  const identity = evidenceLocalTarget(evidence);
  return identity?.kind === "file" ? identity : undefined;
};

/** The display facts of a local subject, which the Evidence ID never covers. */
export const evidenceSubjectDisplay = ({
  subject,
}: SubjectHolder):
  | { readonly name: string; readonly local_path: string }
  | undefined =>
  isLocalSubject(subject)
    ? { name: subject.name, local_path: subject.local_path }
    : undefined;

type EvidenceContent = Omit<EvidenceRecord, "evidence_id">;

const COMMITTED_MEMBERS = [
  "provider",
  "analysis_profile",
  "predicate_type",
  "operation",
  "parameters",
  "raw_result",
  "normalized_result",
  "confidence",
  "authority",
  "environment",
  "limitations",
  "relationship_coverage",
  "locations",
  "evidence_links",
] as const;

/** What an Evidence ID commits to: no display, request or format metadata. */
export const evidenceSemanticContent = (
  evidence: EvidenceContent,
): Record<string, JsonValue> => ({
  subject: evidence.subject.identity,
  ...Object.fromEntries(
    COMMITTED_MEMBERS.map((member) => [member, evidence[member]] as const),
  ),
});

const computeEvidenceId = (evidence: EvidenceContent): string =>
  `ev_${digestCanonicalValue(evidenceSemanticContent(evidence), "Evidence")}`;

/** A fresh issue each time: zod records the refused input on the object it is given. */
const idMismatch = () => ({
  code: "custom" as const,
  path: ["evidence_id"],
  message: "Evidence semantic identifier does not match its record",
});

const carriesOwnId = (evidence: EvidenceRecord): boolean =>
  computeEvidenceId(evidence) === evidence.evidence_id;

const authenticatedEvidenceSchema = evidenceSchema.superRefine(
  (evidence, context) => {
    if (!carriesOwnId(evidence)) context.addIssue(idMismatch());
  },
);

/** Authenticated records whose whole JSON tree is frozen. */
const sealedEvidence = new WeakMap<object, Evidence>();

const sealRecord = (evidence: Evidence): Evidence => {
  freezeJsonSnapshot(evidence);
  sealedEvidence.set(evidence, evidence);
  return evidence;
};

/**
 * Seal a copy of sealed `source` that replaces a few envelope members. The
 * members it shares are registered as sealed first, so sealing the copy never
 * walks their payloads.
 */
const sealRebound = (source: Evidence, rebound: Evidence): Evidence => {
  for (const member of Object.keys(source))
    immutableJsonSnapshotMember(source, member);
  return sealRecord(rebound);
};

/** Parse a record and refuse one whose ID does not match its content. */
export const parseEvidence = (input: unknown): Evidence => {
  const sealed =
    typeof input === "object" && input !== null
      ? sealedEvidence.get(input)
      : undefined;
  if (sealed !== undefined) return sealed;
  admitEvidenceRecordFormat(input);
  return authenticatedEvidenceSchema.parse(input);
};

/** Authenticate and seal; a value that is not already a sealed snapshot is copied. */
export const immutableEvidence = (input: unknown): Evidence => {
  const parsed = parseEvidence(input);
  return sealRecord(
    canBorrowParsedJsonSnapshot(input, parsed) ? input : parsed,
  );
};

/**
 * Authenticate a record `evidenceSchema` has already parsed and the caller
 * exclusively owns, without a second parse or copy.
 */
export const authenticateParsedEvidence = (
  record: Evidence,
  seal: boolean,
): Evidence => {
  const sealed = sealedEvidence.get(record);
  if (sealed !== undefined) return sealed;
  admitEvidenceRecordFormat(record);
  if (!carriesOwnId(record)) throw new z.ZodError([idMismatch()]);
  return seal ? sealRecord(freezeOwnedJsonTreeSnapshot(record)) : record;
};

export const isImmutableEvidence = (evidence: Evidence): boolean =>
  sealedEvidence.has(evidence);

/** Whether two records agree on every member outside the Evidence ID. */
export const evidenceDisplayMetadataAgree = (
  left: Evidence,
  right: Evidence,
): boolean =>
  left.subject?.name === right.subject?.name &&
  left.subject?.local_path === right.subject?.local_path &&
  left.caller_input_path === right.caller_input_path &&
  isDeepStrictEqual(left.caller_input_paths, right.caller_input_paths) &&
  isDeepStrictEqual(left.provider_selection, right.provider_selection);

/**
 * Merge the display metadata of a copy recorded by another session into the
 * retained record. An omission never deletes: the retained caller paths win,
 * the copy's provider selection and file display facts win where present, and
 * any subject that is not a file is kept as retained.
 */
export const adoptEvidenceDisplayMetadata = (
  retained: Evidence,
  incoming: Evidence,
): Evidence => {
  const {
    subject: kept,
    caller_input_path: keptPath,
    caller_input_paths: keptPaths,
    provider_selection: keptSelection,
    ...rest
  } = retained;
  const from = incoming.subject;
  const subject =
    isFileSubject(kept) &&
    isFileSubject(from) &&
    (from.name !== kept.name || from.local_path !== kept.local_path)
      ? {
          ...kept,
          name: from.name,
          local_path: from.local_path || kept.local_path,
        }
      : kept;
  const callerInputPath = keptPath ?? incoming.caller_input_path;
  const callerInputPaths = keptPaths ?? incoming.caller_input_paths;
  const providerSelection = incoming.provider_selection ?? keptSelection;
  if (
    subject === kept &&
    callerInputPath === keptPath &&
    callerInputPaths === keptPaths &&
    isDeepStrictEqual(providerSelection, keptSelection)
  )
    return retained;
  return sealRebound(retained, {
    ...rest,
    ...(subject === undefined ? {} : { subject }),
    ...(callerInputPath === undefined
      ? {}
      : { caller_input_path: callerInputPath }),
    ...(callerInputPaths === undefined
      ? {}
      : { caller_input_paths: callerInputPaths }),
    ...(providerSelection === undefined
      ? {}
      : { provider_selection: providerSelection }),
  } as Evidence);
};

/** Point the display path and name at `target` when the record names its identity. */
export const rebindEvidenceToTargetPath = (
  evidence: Evidence,
  target: EvidenceSubjectTarget,
): Evidence => {
  const { subject } = evidence;
  if (
    !isLocalSubject(subject) ||
    !sameTargetIdentity(
      subject.identity,
      evidenceSubjectTargetIdentity(target),
    ) ||
    (target.path === subject.local_path &&
      (target.name === undefined || target.name === subject.name))
  )
    return evidence;
  const rebound = {
    ...evidence,
    subject: evidenceSubjectSchema.parse({
      ...subject,
      name: target.name ?? displayName(target.path),
      local_path: target.path,
    }),
  };
  // A sealed record keeps its payloads: only the subject and envelope are new.
  return isImmutableEvidence(evidence)
    ? sealRebound(evidence, rebound)
    : immutableEvidence(rebound);
};

/** Record the selected request paths; the Evidence ID does not change. */
export const withEvidenceCallerInputPath = (
  evidence: Evidence,
  rawPath: string | undefined,
  additionalPaths?: CallerInputPaths,
): Evidence => {
  const path =
    rawPath === undefined ? undefined : nulFreeStringSchema.parse(rawPath);
  const owned = immutableEvidence(evidence);
  const paths =
    additionalPaths === undefined
      ? undefined
      : callerInputPathsSchema.parse(additionalPaths);
  return (path === undefined || owned.caller_input_path === path) &&
    (paths === undefined || isDeepStrictEqual(owned.caller_input_paths, paths))
    ? owned
    : sealRebound(owned, {
        ...owned,
        ...(path === undefined ? {} : { caller_input_path: path }),
        ...(paths === undefined ? {} : { caller_input_paths: paths }),
      });
};

/** Record the session's provider selection; the Evidence ID does not change. */
export const withEvidenceProviderSelection = (
  evidence: Evidence,
  selection: ProviderSelectionProvenance | undefined,
): Evidence => {
  if (selection === undefined) return immutableEvidence(evidence);
  const provenance = providerSelectionSchema.parse(selection);
  const owned = immutableEvidence(evidence);
  return isDeepStrictEqual(owned.provider_selection, provenance)
    ? owned
    : sealRebound(owned, { ...owned, provider_selection: provenance });
};

/**
 * The unparsed record for an observation, borrowing the caller's collections;
 * its `evidence_id` is a placeholder.
 */
export const evidenceEnvelopeForAdmission = (
  target: EvidenceSubjectInput,
  provider: EvidenceProvider,
  observation: EvidenceObservationInput,
  callerTarget?: EvidenceCreationOptions["callerTarget"],
) => {
  const subject = evidenceSubject(target);
  const { id, name, version } = provider;
  return {
    ...(callerTarget?.callerInputPath !== undefined &&
    isFileSubject(subject) &&
    subject.local_path === callerTarget.path &&
    sameTargetIdentity(subject.identity, binaryTargetIdentity(callerTarget))
      ? { caller_input_path: callerTarget.callerInputPath }
      : {}),
    evidence_id: `ev_${"0".repeat(64)}`,
    evidence_format: EVIDENCE_FORMAT_REVISION,
    subject,
    provider: { id, name, version },
    analysis_profile: observation.analysisProfile ?? null,
    predicate_type: observation.predicateType ?? ANALYSIS_EVIDENCE_PREDICATE,
    operation: observation.operation,
    parameters: observation.parameters,
    raw_result: observation.rawResult ?? null,
    normalized_result: observation.result,
    confidence: observation.confidence ?? "observed",
    authority:
      observation.authority ??
      // An unknown target names no artifact, so it cannot claim shipment.
      (subject.identity.kind === "unknown"
        ? "analyst-inference"
        : "shipped-artifact"),
    environment: observation.environment ?? null,
    limitations: observation.limitations ?? [],
    relationship_coverage: observation.relationshipCoverage ?? null,
    locations: observation.locations ?? [],
    evidence_links: observation.evidenceLinks ?? [],
  };
};

const immutableResultEvidenceSchema = evidenceSchema.safeExtend({
  normalized_result: z
    .custom<JsonValue>(isImmutableJsonSnapshot)
    .superRefine((value, context) => {
      const problem = jsonValueValidationIssue(value);
      if (problem !== undefined)
        context.addIssue({ code: "custom", message: problem });
    }),
});

/** Parse the envelope once; a sealed result is borrowed instead of copied. */
const normalizeObservation = (
  target: EvidenceSubjectInput,
  provider: EvidenceProvider,
  observation: EvidenceObservationInput,
  callerTarget?: EvidenceCreationOptions["callerTarget"],
) => {
  const { result } = observation;
  const sharedResult =
    typeof result === "object" &&
    result !== null &&
    isImmutableJsonSnapshot(result);
  return {
    sharedResult,
    normalized: (sharedResult
      ? immutableResultEvidenceSchema
      : evidenceSchema
    ).parse(
      evidenceEnvelopeForAdmission(target, provider, observation, callerTarget),
    ),
  };
};

/** Create the Evidence of one observation; it is sealed when asked, or when the result already is. */
export const createEvidence = (
  target: EvidenceSubjectInput,
  provider: EvidenceProvider,
  observation: EvidenceObservationInput,
  options?: EvidenceCreationOptions,
): Evidence => {
  const { normalized, sharedResult } = normalizeObservation(
    target,
    provider,
    observation,
    options?.callerTarget,
  );
  const evidence = {
    ...normalized,
    evidence_id: computeEvidenceId(normalized),
  };
  if (sharedResult || options?.immutable === true) {
    // The parse cloned every mutable payload into a tree this record owns.
    freezeOwnedJsonTreeSnapshot(evidence);
    sealedEvidence.set(evidence, evidence);
  }
  return evidence;
};

/** `createEvidence` for a sealed result, yielding between bounded steps of validation and hashing. */
export function* createImmutableEvidenceSteps(
  target: EvidenceSubjectInput,
  provider: EvidenceProvider,
  observation: EvidenceObservation,
): Generator<void, Evidence> {
  if (!isImmutableJsonSnapshot(observation.result))
    throw new TypeError(
      "Cooperative Evidence requires an authenticated immutable result",
    );
  // The parse below then reuses this validation instead of walking the result again.
  yield* jsonValueValidationSteps(observation.result);
  const { normalized } = normalizeObservation(target, provider, observation);
  const digest = yield* canonicalJsonDigestSteps(
    evidenceSemanticContent(normalized),
  );
  return sealRecord({ ...normalized, evidence_id: `ev_${digest}` });
}
