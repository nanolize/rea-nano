import { err, ok, type Result } from "./result.js";
import type {
  TargetFailureFacts,
  TargetFailureOf,
  TruncatedExtent,
} from "./targetFailure.js";

/** `limit`: a named decode budget stopped the parse; the input is not shown invalid. */
export type ParseFailureKind =
  | "malformed"
  | "truncated"
  | "unsupported"
  | "limit";

export interface LimitRef {
  readonly name: string;
  readonly maximum: number;
  /** Smallest value that admits the input, when measured; bigint past safe integers. */
  readonly required?: number | bigint;
}

/** JSON-safe public form of a limit: a bigint `required` becomes a decimal string. */
export function reportedParseLimit({ name, maximum, required }: LimitRef) {
  return {
    boundary: name,
    maximum,
    ...(required === undefined
      ? {}
      : {
          required: typeof required === "bigint" ? String(required) : required,
        }),
  };
}

export type ParseFailure =
  | TargetFailureOf<"malformed" | "truncated" | "unsupported">
  | (TargetFailureFacts & {
      readonly kind: "limit";
      readonly limit: LimitRef;
    });

type ParseFailureOf<Kind extends ParseFailureKind> = Extract<
  ParseFailure,
  { readonly kind: Kind }
>;

export class ParseFailureError<
  Kind extends ParseFailureKind = ParseFailureKind,
> extends Error {
  readonly _tag = "ParseFailureError";

  constructor(
    readonly failure: ParseFailureOf<Kind>,
    options?: ErrorOptions,
  ) {
    super(failure.detail, options);
    this.name = "ParseFailureError";
  }

  get kind(): Kind {
    return this.failure.kind as Kind;
  }
}

type ParseFailureSite = Pick<TargetFailureFacts, "offset" | "field"> & {
  readonly cause?: unknown;
};

function raise<Kind extends ParseFailureKind>(
  failure: ParseFailureOf<Kind>,
  cause: unknown,
): ParseFailureError<Kind> {
  return cause === undefined
    ? new ParseFailureError(failure)
    : new ParseFailureError(failure, { cause });
}

export function malformedInput(
  format: string,
  detail: string,
  { cause, ...at }: ParseFailureSite = {},
): ParseFailureError<"malformed"> {
  return raise({ kind: "malformed", format, detail, ...at }, cause);
}

export function truncatedInput(
  format: string,
  detail: string,
  {
    cause,
    extent,
    ...at
  }: ParseFailureSite & { readonly extent?: TruncatedExtent } = {},
): ParseFailureError<"truncated"> {
  const failure: TargetFailureOf<"truncated"> =
    extent === undefined
      ? { kind: "truncated", format, detail, ...at }
      : { kind: "truncated", format, detail, ...at, extent };
  return raise(failure, cause);
}

export function unsupportedInput(
  format: string,
  detail: string,
  {
    cause,
    undecodedContent = false,
    ...at
  }: ParseFailureSite & { readonly undecodedContent?: boolean } = {},
): ParseFailureError<"unsupported"> {
  return raise(
    { kind: "unsupported", format, detail, ...at, undecodedContent },
    cause,
  );
}

export function decodeLimit(
  format: string,
  detail: string,
  limit: LimitRef,
  { cause, ...at }: ParseFailureSite = {},
): ParseFailureError<"limit"> {
  return raise({ kind: "limit", format, detail, ...at, limit }, cause);
}

export type HostRangeErrorKind = "stack-overflow" | "host-capacity";

const CAPACITY_CODES = ["ERR_STRING_TOO_LONG", "ERR_BUFFER_TOO_LARGE"];
const CAPACITY_MESSAGES = [
  "Invalid string length",
  "Array buffer allocation failed",
  "Invalid array length",
];

/** What a host error says about the work that raised it; undefined for any other error. */
export function hostRangeErrorKind(
  cause: unknown,
): HostRangeErrorKind | undefined {
  if (!(cause instanceof Error)) return undefined;
  // Node reports an over-long string as a plain Error carrying one of these codes.
  if ("code" in cause && CAPACITY_CODES.includes(String(cause.code)))
    return "host-capacity";
  if (!(cause instanceof RangeError)) return undefined;
  const { message } = cause;
  if (message === "Maximum call stack size exceeded") return "stack-overflow";
  return CAPACITY_MESSAGES.includes(message) ||
    message.startsWith("Invalid typed array length")
    ? "host-capacity"
    : undefined;
}

export function isHostLimitFailure(cause: unknown): boolean {
  return hostRangeErrorKind(cause) !== undefined;
}

export function parseFailureFromCause(
  cause: unknown,
): ParseFailureError | undefined {
  return cause instanceof ParseFailureError ? cause : undefined;
}

/** A parser's reported failure as a result; any other exception propagates. */
export function captureParseFailure<T>(
  read: () => T,
): Result<T, ParseFailureError> {
  try {
    return ok(read());
  } catch (cause) {
    if (cause instanceof ParseFailureError) return err(cause);
    throw cause;
  }
}
