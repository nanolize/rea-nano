import { z } from "zod";
import { trimTrailing } from "../kernel/trimEdges.js";

export interface OffsetDateTimeInstant {
  readonly epochSecond: number;
  /** The exact fractional second's digits, without trailing zeroes. */
  readonly fraction: string;
}

const CALENDAR_DATE = String.raw`(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))`;
const CLOCK_TIME = String.raw`(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?`;
const UTC_OFFSET = String.raw`(?:Z|[+\x2d](?:[01]\d|2[0-3]):[0-5]\d)`;

/**
 * ISO-8601 with optional seconds, any fractional precision and an explicit
 * offset. The grammar is REA's own so it does not move with the validator
 * version; `\x2d` keeps the pattern valid in Unicode-set (`v`) mode.
 */
export const offsetDateTimeSchema = z
  .string()
  .regex(
    new RegExp(`^${CALENDAR_DATE}T${CLOCK_TIME}${UTC_OFFSET}$`, "u"),
    "Use an ISO-8601 date-time with an explicit UTC offset",
  );

export const utcDateTimeSchema = z
  .string()
  .regex(
    new RegExp(`^${CALENDAR_DATE}T${CLOCK_TIME}Z$`, "u"),
    "Use an ISO-8601 date-time in UTC",
  );

const withoutTrailingZeroes = (digits: string): string =>
  trimTrailing(digits, (digit) => digit === "0");

export function parseOffsetDateTimeInstant(
  value: string,
): OffsetDateTimeInstant {
  const parts = /^(.*?)(?:\.(\d+))?(Z|[+\x2d]\d{2}:\d{2})$/u.exec(value);
  if (parts === null)
    throw new TypeError("Expected a validated offset date-time.");
  // The fraction is kept as digits; Date only supplies the whole second.
  const milliseconds = Date.parse(`${parts[1] ?? ""}${parts[3] ?? ""}`);
  if (!Number.isSafeInteger(milliseconds) || milliseconds % 1000 !== 0)
    throw new TypeError(
      "Offset date-time is outside the supported time range.",
    );
  return {
    epochSecond: milliseconds / 1000,
    fraction: withoutTrailingZeroes(parts[2] ?? ""),
  };
}

export interface RecordedDateTimeReading {
  readonly instant: OffsetDateTimeInstant;
  readonly spelling: {
    readonly separator: "T" | " ";
    readonly secondsPresent: boolean;
    readonly fractionDigits: number;
    readonly zone: string;
  };
}

/** A reading, "invalid" for a recognized spelling of no real instant, or undefined. */
function inspectRecordedDateTime(
  value: string,
): RecordedDateTimeReading | "invalid" | undefined {
  const parts =
    /^(\d{4}-\d{2}-\d{2})([T ])(\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?$/u.exec(
      value,
    );
  if (parts === null) return undefined;
  const [, date, separator, time, seconds, fraction = "", zone = ""] = parts;
  // A missing zone reads as UTC and `+hhmm` as `+hh:mm`.
  const offset =
    zone === "" ? "Z" : zone.replace(/^(...)(\d\d)$/u, "$1:$2");
  const clock =
    seconds === undefined
      ? time
      : `${time}:${seconds}${fraction === "" ? "" : `.${fraction}`}`;
  const normalized = offsetDateTimeSchema.safeParse(
    `${date}T${clock}${offset}`,
  );
  if (!normalized.success) return "invalid";
  return {
    instant: parseOffsetDateTimeInstant(normalized.data),
    spelling: {
      separator: separator as "T" | " ",
      secondsPresent: seconds !== undefined,
      fractionDigits: fraction.length,
      zone,
    },
  };
}

export function readRecordedDateTime(
  value: string,
): RecordedDateTimeReading | undefined {
  const reading = inspectRecordedDateTime(value);
  return reading === "invalid" ? undefined : reading;
}

/** A recorded start: an ISO spelling read exactly, or else whatever `Date` parses. */
export function readRecordedStart(value: string):
  | {
      readonly instant: OffsetDateTimeInstant;
      readonly interpretation: "recorded-iso" | "native-date";
    }
  | undefined {
  const reading = inspectRecordedDateTime(value);
  if (reading === "invalid") return undefined;
  if (reading !== undefined)
    return { instant: reading.instant, interpretation: "recorded-iso" };
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return undefined;
  return {
    instant: offsetDateTimeInstantFromEpochMilliseconds(milliseconds),
    interpretation: "native-date",
  };
}

export function offsetDateTimeInstantFromEpochMilliseconds(
  epochMilliseconds: number,
): OffsetDateTimeInstant {
  if (!Number.isFinite(epochMilliseconds))
    throw new TypeError("Expected finite epoch milliseconds.");
  if (Math.abs(epochMilliseconds) > Number.MAX_SAFE_INTEGER)
    return { epochSecond: epochMilliseconds / 1000, fraction: "" };
  const epochSecond = Math.floor(epochMilliseconds / 1000);
  const { fraction } = decimalSeconds(epochMilliseconds - epochSecond * 1000);
  return { epochSecond, fraction };
}

/**
 * Nonnegative milliseconds as exact decimal seconds: the digits of the
 * number's shortest spelling with the decimal point moved three places left.
 */
function decimalSeconds(milliseconds: number): {
  readonly seconds: number;
  readonly fraction: string;
} {
  if (milliseconds === 0) return { seconds: 0, fraction: "" };
  const [mantissa = "", exponent = "0"] = String(milliseconds).split("e");
  const [integer = "", decimals = ""] = mantissa.split(".");
  const digits = integer + decimals;
  // How many of `digits` belong to the whole seconds.
  const whole = integer.length + Number(exponent) - 3;
  return whole > 0
    ? {
        seconds: Number(digits.slice(0, whole).padEnd(whole, "0")),
        fraction: withoutTrailingZeroes(digits.slice(whole)),
      }
    : {
        seconds: 0,
        fraction: withoutTrailingZeroes("0".repeat(-whole) + digits),
      };
}

const digitAt = (fraction: string, index: number): number =>
  (fraction.charCodeAt(index) || 48) - 48;

/** Adds nonnegative milliseconds exactly; undefined when the duration or the sum is out of range. */
export function addOffsetDateTimeMilliseconds(
  start: OffsetDateTimeInstant,
  milliseconds: number,
): OffsetDateTimeInstant | undefined {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return undefined;
  if (milliseconds === 0) return start;
  const duration = decimalSeconds(milliseconds);
  const wholeSeconds = start.epochSecond + duration.seconds;
  if (!Number.isSafeInteger(wholeSeconds)) return undefined;
  let fraction = "";
  let carry = 0;
  let index = Math.max(start.fraction.length, duration.fraction.length);
  while (index-- > 0) {
    const sum =
      digitAt(start.fraction, index) + digitAt(duration.fraction, index) + carry;
    fraction = String(sum % 10) + fraction;
    carry = Math.floor(sum / 10);
  }
  const epochSecond = wholeSeconds + carry;
  return Number.isSafeInteger(epochSecond)
    ? { epochSecond, fraction: withoutTrailingZeroes(fraction) }
    : undefined;
}

export function compareOffsetDateTimeInstants(
  left: OffsetDateTimeInstant,
  right: OffsetDateTimeInstant,
): number {
  if (left.epochSecond !== right.epochSecond)
    return left.epochSecond < right.epochSecond ? -1 : 1;
  const length = Math.max(left.fraction.length, right.fraction.length);
  for (let index = 0; index < length; index++) {
    const difference =
      digitAt(left.fraction, index) - digitAt(right.fraction, index);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }
  return 0;
}
