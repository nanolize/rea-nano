export const FIXED_ALLOWANCE_KINDS = [
  "parser",
  "count",
  "bytes",
  "report",
  "input",
  "capture",
  "live",
  "work",
] as const;
export type FixedAllowanceKind = (typeof FIXED_ALLOWANCE_KINDS)[number];

const UNCHANGED = "Repeating the unchanged request fails the same way.";
const HOST_MEMORY =
  "Worker memory limits, inherited limits, and additional host memory do not raise it.";
const WAITING = "Waiting for an active analysis to finish does not raise it.";

export function fixedAllowanceRemediation(
  allowance: string,
  kind: FixedAllowanceKind,
): string {
  const fixed = (noun: string, ...guidance: string[]): string =>
    [`${allowance} is a fixed ${noun}.`, ...guidance].join(" ");
  switch (kind) {
    case "parser":
      return fixed(
        "allowance",
        HOST_MEMORY,
        "Select another complete input within the allowance when that preserves the needed observation.",
        UNCHANGED,
      );
    case "count":
      return fixed("count", WAITING, UNCHANGED);
    case "bytes":
      return fixed("byte allowance", WAITING, UNCHANGED);
    case "report":
      return fixed(
        "report allowance",
        "This refusal does not leave a completed report or Evidence record to retrieve, and complete CLI JSON does not raise it.",
        UNCHANGED,
      );
    case "input":
      return `Select a suitable complete artifact within ${allowance}. Increasing an evidence-reply file-size allowance does not admit this input. Do not truncate required bytes. ${UNCHANGED}`;
    case "capture":
      return fixed("capture allowance", HOST_MEMORY, UNCHANGED);
    case "live":
      return fixed(
        "capture allowance",
        HOST_MEMORY,
        "Capturing the same output exceeds the allowance again; live output may change between requests.",
      );
    case "work":
      return fixed(
        "work allowance",
        "Worker CPU limits and additional CPU time do not raise it.",
        "Select another complete artifact within the allowance.",
        UNCHANGED,
      );
  }
}

export interface FixedAllowance {
  readonly name: string;
  readonly kind: FixedAllowanceKind;
  /** The ceiling, in `unit`. */
  readonly limit?: number;
  readonly unit?: string;
  /** One sentence: a request change that stays within the ceiling. */
  readonly narrowing?: string;
}

export type FixedCeilingFacts = Pick<
  FixedAllowance,
  "limit" | "unit" | "narrowing"
>;

type FixedAllowanceOptions = {
  readonly retryable: false;
  readonly fixedAllowance: FixedAllowance;
};

export function fixedAllowanceOptions(
  allowance: string,
  kind: FixedAllowanceKind,
  facts: FixedCeilingFacts = {},
): FixedAllowanceOptions {
  return { retryable: false, fixedAllowance: { name: allowance, kind, ...facts } };
}

export function fixedProducerInputAllowance(
  bytes: number,
  allowance: string,
): FixedAllowanceOptions {
  return fixedAllowanceOptions(allowance, "input", {
    limit: bytes,
    unit: "bytes",
  });
}
