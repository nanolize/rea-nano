import { z } from "zod";

import { isRecord } from "../kernel/isRecord.js";
import { ParseFailureError, unsupportedInput } from "./parseFailure.js";

/**
 * The Evidence format revision this release writes and reads; bundles and
 * records name it in `evidence_format`, and any other revision is refused.
 *
 * Revision 2: `subject.identity` names the target identity and the Evidence ID
 * commits to it. Records may still omit
 * `relationship_coverage.limited_directions` on partial and unknown coverage
 * until the revision advances.
 */
export const EVIDENCE_FORMAT_REVISION = 2;

export const RECREATE_EVIDENCE_GUIDANCE =
  "Recreate observations with the current REA release; re-exporting an earlier bundle does not update its format or identities.";

export const evidenceFormatSchema = z.literal(EVIDENCE_FORMAT_REVISION, {
  error: `evidence_format must be ${EVIDENCE_FORMAT_REVISION}. ${RECREATE_EVIDENCE_GUIDANCE}`,
});

const CARRIERS = {
  "evidence-bundle": "Evidence bundle",
  "evidence-record": "Evidence record",
} as const;

/** A bundle or record written in a format revision this release does not read. */
export type UnsupportedEvidenceFormat = ParseFailureError<"unsupported">;

export const isUnsupportedEvidenceFormat = (
  cause: unknown,
): cause is UnsupportedEvidenceFormat =>
  cause instanceof ParseFailureError &&
  cause.kind === "unsupported" &&
  Object.hasOwn(CARRIERS, cause.failure.format);

const admitFormat = (input: object, format: keyof typeof CARRIERS): void => {
  const found: unknown = Reflect.get(input, "evidence_format");
  if (found === EVIDENCE_FORMAT_REVISION) return;
  const noun = CARRIERS[format];
  throw unsupportedInput(
    format,
    `${
      found === undefined
        ? `This ${noun} predates format revision ${EVIDENCE_FORMAT_REVISION}`
        : `${noun} format ${JSON.stringify(found)} is not format ${EVIDENCE_FORMAT_REVISION}`
    }, which this REA release reads. ${RECREATE_EVIDENCE_GUIDANCE}`,
    { field: "evidence_format", undecodedContent: true },
  );
};

/** Members every Evidence record of every revision has carried. */
const PERENNIAL_RECORD_MEMBERS = [
  "evidence_id",
  "provider",
  "predicate_type",
  "operation",
  "normalized_result",
];

/**
 * Refuse a standalone record of another revision before its shape is read.
 * An unmarked object counts as an earlier record only when it has every
 * perennial member; anything else is left to the record schema.
 */
export const admitEvidenceRecordFormat = (input: unknown): void => {
  if (
    isRecord(input) &&
    Object.hasOwn(input, "evidence_id") &&
    (Object.hasOwn(input, "evidence_format") ||
      PERENNIAL_RECORD_MEMBERS.every((member) => Object.hasOwn(input, member)))
  )
    admitFormat(input, "evidence-record");
};

/**
 * Refuse a bundle of another revision, or a record of one that it carries,
 * before its shape is read. Input without `records` is left to the bundle schema.
 */
export const admitEvidenceBundleFormat = (input: unknown): void => {
  if (!isRecord(input) || !Object.hasOwn(input, "records")) return;
  admitFormat(input, "evidence-bundle");
  if (Array.isArray(input.records))
    input.records.forEach(admitEvidenceRecordFormat);
};
