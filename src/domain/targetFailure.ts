/** Every kind, in the order the error reference lists them. */
export const TARGET_FAILURE_KINDS = [
  "selection",
  "unrecognized",
  "unsupported",
  "malformed",
  "truncated",
  "integrity",
  "conflict",
  "changed",
  "access",
  "io",
] as const;
export type TargetFailureKind = (typeof TARGET_FAILURE_KINDS)[number];

export interface TargetFailureFacts {
  /** The format whose owner established the failure, such as `elf`. */
  readonly format: string;
  /** For people; never parsed. */
  readonly detail: string;
  readonly offset?: number;
  readonly field?: string;
}

/** Bytes the input holds from a truncated structure's start, and bytes it declares. */
export interface TruncatedExtent {
  readonly availableBytes: number;
  readonly requiredBytes: number;
}

/** One input of a composite request, named by the request field that chose it. */
export interface TargetFailureInput {
  readonly field: string;
  readonly path: string;
}

// Distributes, so every kind stays its own union member for `TargetFailureOf`.
// `undecodedContent`: the input holds the content in a form the decoder cannot read.
// `inputs`: two or more inputs that each parse but disagree.
// `transient`: the host errno was EAGAIN, EINTR or a timeout.
type FactlessFailure<Kind extends TargetFailureKind> = Kind extends unknown
  ? { readonly kind: Kind }
  : never;

export type TargetFailure = TargetFailureFacts &
  (
    | FactlessFailure<
        | "selection"
        | "unrecognized"
        | "malformed"
        | "integrity"
        | "changed"
        | "access"
      >
    | { readonly kind: "unsupported"; readonly undecodedContent: boolean }
    | { readonly kind: "truncated"; readonly extent?: TruncatedExtent }
    | {
        readonly kind: "conflict";
        readonly inputs: readonly TargetFailureInput[];
      }
    | { readonly kind: "io"; readonly transient: boolean }
  );

export type TargetFailureOf<Kind extends TargetFailureKind> = Extract<
  TargetFailure,
  { readonly kind: Kind }
>;

export type FormatTargetFailure = TargetFailureOf<
  "malformed" | "truncated" | "unsupported"
>;

/** `none`: the target must change; `backoff`: retry later; `after_change`: change the request. */
export type TargetFailureRetry = "none" | "backoff" | "after_change";

export type TargetFailureRecovery =
  | "fix_request"
  | "choose_another_tool"
  | "choose_another_target"
  | "reacquire_complete_file"
  | "replace_or_record_integrity"
  | "check_input_pairing"
  | "retry_on_stable_copy"
  | "fix_permissions"
  | "check_host";

export interface TargetFailureProjection {
  readonly title: string;
  readonly code:
    | "invalid_request"
    | "unsupported_target"
    | "target_integrity_mismatch"
    | "input_conflict"
    | "artifact_changed"
    | "access_denied"
    | "host_io_failed";
  readonly category:
    | "invalid_input"
    | "unsupported_target"
    | "integrity_mismatch"
    | "unavailable"
    | "execution_failure";
  /** `io` refines this from its `transient` fact. */
  readonly retry: TargetFailureRetry;
  readonly recovery: TargetFailureRecovery;
}

export const TARGET_FAILURE_PROJECTIONS = {
  selection: {
    title: "Unselectable",
    code: "invalid_request",
    category: "invalid_input",
    retry: "after_change",
    recovery: "fix_request",
  },
  unrecognized: {
    title: "Unrecognized",
    code: "unsupported_target",
    category: "unsupported_target",
    retry: "none",
    recovery: "choose_another_tool",
  },
  unsupported: {
    title: "Unsupported",
    code: "unsupported_target",
    category: "unsupported_target",
    retry: "none",
    recovery: "choose_another_tool",
  },
  malformed: {
    title: "Malformed",
    code: "unsupported_target",
    category: "unsupported_target",
    retry: "none",
    recovery: "choose_another_target",
  },
  truncated: {
    title: "Truncated",
    code: "unsupported_target",
    category: "unsupported_target",
    retry: "none",
    recovery: "reacquire_complete_file",
  },
  integrity: {
    title: "Integrity-mismatched",
    code: "target_integrity_mismatch",
    category: "integrity_mismatch",
    retry: "none",
    recovery: "replace_or_record_integrity",
  },
  conflict: {
    title: "Conflicting",
    code: "input_conflict",
    category: "invalid_input",
    retry: "after_change",
    recovery: "check_input_pairing",
  },
  changed: {
    title: "Changed",
    code: "artifact_changed",
    category: "integrity_mismatch",
    retry: "backoff",
    recovery: "retry_on_stable_copy",
  },
  access: {
    title: "Inaccessible",
    code: "access_denied",
    category: "unavailable",
    retry: "after_change",
    recovery: "fix_permissions",
  },
  io: {
    title: "Unreadable",
    code: "host_io_failed",
    category: "execution_failure",
    retry: "none",
    recovery: "check_host",
  },
} as const satisfies Readonly<
  Record<TargetFailureKind, TargetFailureProjection>
>;

export function unhandledTargetFailureCase(value: never): never {
  throw new TypeError(
    `Unhandled target failure case: ${JSON.stringify(value)}`,
  );
}

export function targetFailureRetry(failure: TargetFailure): TargetFailureRetry {
  if (failure.kind === "io" && failure.transient) return "backoff";
  return TARGET_FAILURE_PROJECTIONS[failure.kind].retry;
}

type DetailValue =
  | string
  | number
  | readonly Readonly<Record<string, string>>[];

export function targetFailureDetails(
  failure: TargetFailure,
): Readonly<Record<string, DetailValue>> {
  const details: Record<string, DetailValue> = {
    failure_kind: failure.kind,
    format: failure.format,
  };
  if (failure.offset !== undefined) details["offset"] = failure.offset;
  if (failure.field !== undefined) details["field"] = failure.field;
  if (failure.kind === "truncated" && failure.extent !== undefined) {
    details["available_bytes"] = failure.extent.availableBytes;
    details["required_bytes"] = failure.extent.requiredBytes;
  } else if (failure.kind === "conflict")
    details["inputs"] = failure.inputs.map(({ field, path }) => ({
      field,
      path,
    }));
  else if (!TARGET_FAILURE_KINDS.includes(failure.kind))
    return unhandledTargetFailureCase(failure as never);
  return details;
}

/** Operations and providers that read what the refusing operation could not. */
export interface TargetFailureAlternatives {
  readonly operations?: readonly string[];
  readonly providers?: readonly string[];
}

export interface TargetFailureSpelling {
  readonly operation: (operation: string) => string;
  readonly provider: (providerId: string) => string;
}

export const MCP_TARGET_FAILURE_SPELLING: TargetFailureSpelling = {
  operation: (operation) => operation,
  provider: (providerId) => `open_binary with provider_id "${providerId}"`,
};

export interface TargetFailureRecoveryFacts {
  readonly operation: string;
  readonly kind: TargetFailureKind;
  readonly format: string;
  /** The conflicting inputs' request fields, in the adapter's spelling. */
  readonly inputFields?: readonly string[];
  readonly transient?: boolean;
  readonly alternatives?: TargetFailureAlternatives;
}

const anyOf = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""}`;

function alternativesSentence(
  { operations = [], providers = [] }: TargetFailureAlternatives,
  spelling: TargetFailureSpelling,
): string {
  const tools = anyOf(operations.map(spelling.operation));
  const reopen = anyOf(providers.map(spelling.provider));
  if (operations.length === 0)
    return providers.length === 0
      ? "Choose another operation or provider for this target"
      : `Reopen this target with ${reopen}`;
  return providers.length === 0
    ? `Use ${tools} for this target`
    : `Use ${tools} for this target, or reopen it with ${reopen}`;
}

/** The only place recovery text is written; adapters differ in `spelling` alone. */
export function renderTargetFailureRecovery(
  facts: TargetFailureRecoveryFacts,
  spelling: TargetFailureSpelling,
): string {
  const operation = spelling.operation(facts.operation);
  const { format } = facts;
  const { recovery } = TARGET_FAILURE_PROJECTIONS[facts.kind];
  const alternatives = (): string =>
    alternativesSentence(facts.alternatives ?? {}, spelling);
  switch (recovery) {
    case "fix_request":
      return "Correct the request so it names a valid target for this operation, then retry.";
    case "choose_another_tool":
      return `The selected target's ${format} form is outside what ${operation} reads. ${alternatives()}.`;
    case "choose_another_target":
      return `The selected target's ${format} bytes break that format's rules where ${operation} reads them. The request arguments are not at fault, so changing them will not help. ${alternatives()}, or select a well-formed copy.`;
    case "reacquire_complete_file":
      return `The selected target's ${format} bytes end before a structure they declare. The request arguments are not at fault. Re-acquire the complete file and retry; do not pad or cut the bytes.`;
    case "replace_or_record_integrity":
      return "The target's bytes contradict a checksum or digest they declare. Get a fresh copy, or rerun with integrity_policy=record-and-continue to keep the observed bytes as untrusted.";
    case "check_input_pairing":
      return `The selected inputs (${facts.inputFields?.length ? facts.inputFields.join(", ") : "all inputs"}) each parse but disagree, so neither is reported as damaged. Select inputs from the same build. If they are from the same build, either may be damaged or its layout may be outside coverage; each input can still be read on its own.`;
    case "retry_on_stable_copy":
      return "The target changed while it was read. Retry once it is stable, or copy it first.";
    case "fix_permissions":
      return "Host permissions denied the read. Grant read access to the selected path, then retry.";
    case "check_host":
      return facts.transient === true
        ? "The host reported a transient read failure. Retry with backoff."
        : "The host could not read the target. Check the device and file before retrying.";
    default:
      return unhandledTargetFailureCase(recovery);
  }
}

export function targetFailureRecovery(
  operation: string,
  failure: TargetFailure,
  alternatives?: TargetFailureAlternatives,
  spelling: TargetFailureSpelling = MCP_TARGET_FAILURE_SPELLING,
): string {
  const facts: TargetFailureRecoveryFacts = {
    operation,
    kind: failure.kind,
    format: failure.format,
    transient: failure.kind === "io" && failure.transient,
    ...(failure.kind === "conflict"
      ? { inputFields: failure.inputs.map((input) => input.field) }
      : {}),
    ...(alternatives === undefined ? {} : { alternatives }),
  };
  return renderTargetFailureRecovery(facts, spelling);
}
