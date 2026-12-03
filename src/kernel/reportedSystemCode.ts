function stringCode(value: object): string | undefined {
  const code: unknown = "code" in value ? value.code : undefined;
  return typeof code === "string" ? code : undefined;
}

/** The string `code` of any caught object, plain objects included. */
export function reportedSystemCode(cause: unknown): string | undefined {
  return typeof cause === "object" && cause !== null
    ? stringCode(cause)
    : undefined;
}

export function systemCodeFromError(cause: unknown): string | undefined {
  return cause instanceof Error ? stringCode(cause) : undefined;
}
