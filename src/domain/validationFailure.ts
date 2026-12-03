import { z } from "zod";
import { errorMessage } from "../kernel/errorMessage.js";

export interface ValidationIssueFacts {
  readonly path: readonly (string | number)[];
  /** The `constraint` a custom refinement put in the first issue's params. */
  readonly constraint: string | undefined;
  readonly remainingIssueCount: number;
}

export function firstValidationIssue(
  cause: unknown,
): ValidationIssueFacts | undefined {
  if (!(cause instanceof z.ZodError)) return undefined;
  const { issues } = cause;
  const first = issues[0];
  if (first === undefined) return undefined;
  const constraint: unknown =
    first.code === "custom" ? first.params?.["constraint"] : undefined;
  return {
    path: first.path.map((key) =>
      typeof key === "number" ? key : String(key),
    ),
    constraint: typeof constraint === "string" ? constraint : undefined,
    remainingIssueCount: issues.length - 1,
  };
}

export function describeValidationFailure(cause: unknown): string {
  if (!(cause instanceof z.ZodError)) return errorMessage(cause);
  const { issues } = cause;
  const first = issues[0];
  const location = first?.path.length
    ? first.path.map(String).join(".")
    : "the document root";
  const more =
    issues.length > 1 ? ` (${String(issues.length - 1)} more issues)` : "";
  return `at ${location}: ${first?.message ?? "invalid value"}${more}`;
}
