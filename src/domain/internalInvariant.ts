/** A REA defect: a state its own earlier checks rule out, never a fact about the input. */
export class InternalInvariantError extends Error {
  readonly _tag = "InternalInvariantError";
  override name = "InternalInvariantError";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

export function invariantViolation(
  message: string,
  options?: ErrorOptions,
): InternalInvariantError {
  return new InternalInvariantError(message, options);
}
