/** The recorded spelling's coordinates, not WHATWG's normalized ones. */
export interface RecordedTransportUrl {
  readonly origin: string | null;
  readonly path: string | null;
  /** WHATWG query spelling, `?` for an explicitly empty one; present only on request. */
  readonly query?: string;
  /** The userinfo span in the value, or "ambiguous" when it has no safe raw span. */
  readonly credentials:
    | { readonly start: number; readonly end: number }
    | "ambiguous"
    | null;
}

const SPECIAL_SCHEMES = ["ftp:", "file:", "http:", "https:", "ws:", "wss:"];

/** Index of the first of `characters` at or after `from`, or the length. */
function firstOf(value: string, characters: string, from: number): number {
  let index = from;
  while (index < value.length && !characters.includes(value.charAt(index)))
    index++;
  return index;
}

/**
 * Reads transport URL syntax for credential exclusion and recorded-path
 * projection. The path is cut from the raw text, because `URL.pathname`
 * removes observed dot segments.
 */
export function parseRecordedTransportUrl(
  value: string,
  options: {
    readonly includeQuery?: boolean;
    /** Request context that only helps recognize credentials; never projected. */
    readonly credentialBaseUrl?: string;
  } = {},
): RecordedTransportUrl {
  const absolute = URL.parse(value);
  // A reference is resolved only to recognize credentials, including
  // WHATWG's backslash and control-character spellings.
  let resolved = absolute ?? URL.parse(value, "https://rea.invalid");
  if (options.credentialBaseUrl !== undefined) {
    const base = URL.parse(options.credentialBaseUrl);
    if (base !== null) {
      // A relative value does not inherit the request's own credentials.
      base.username = "";
      base.password = "";
      resolved = URL.parse(value, base);
    }
  }
  const hasCredentials =
    resolved !== null && (resolved.username !== "" || resolved.password !== "");
  const unspanned = hasCredentials ? "ambiguous" : null;
  const origin =
    absolute === null || absolute.origin === "null" ? null : absolute.origin;

  const lead = /^[\x00-\x20]*(?:([A-Za-z][A-Za-z0-9+.-]*):)?\/\//u.exec(value);
  if (lead === null) return { origin, path: null, credentials: unspanned };
  const authorityStart = lead[0].length;
  const scheme = resolved?.protocol ?? `${lead[1]?.toLowerCase() ?? "https"}:`;
  // WHATWG also ends a special scheme's authority at a backslash.
  const special = SPECIAL_SCHEMES.includes(scheme);
  const authorityEnd = firstOf(value, special ? "/?#\\" : "/?#", authorityStart);
  const authority = value.slice(authorityStart, authorityEnd);
  const stable = authority !== "" && !/[\t\n\r]/u.test(authority);
  const userinfoLength = authority.lastIndexOf("@") + 1;
  const credentials =
    userinfoLength > 0 && (stable || !hasCredentials)
      ? { start: authorityStart, end: authorityStart + userinfoLength }
      : unspanned;
  // Only an unpadded scheme://authority has a recorded absolute path.
  if (
    origin === null ||
    absolute === null ||
    !stable ||
    !/^[A-Za-z][A-Za-z0-9+.-]*:\/\//u.test(value) ||
    value[authorityEnd] === "\\"
  )
    return { origin, path: null, credentials };
  const pathEnd = firstOf(value, "?#", authorityEnd);
  const path =
    value[authorityEnd] === "/" ? value.slice(authorityEnd, pathEnd) : "/";
  if (options.includeQuery !== true) return { origin, path, credentials };
  const query = absolute.search || (value[pathEnd] === "?" ? "?" : "");
  return { origin, path, credentials, query };
}

function formComponent(raw: string): string {
  if (!/[%+\uD800-\uDFFF]/u.test(raw)) return raw;
  if (!/[\uD800-\uDFFF]/u.test(raw))
    try {
      return decodeURIComponent(raw.replaceAll("+", " "));
    } catch {
      // Malformed escapes take the replacement semantics below.
    }
  return new URLSearchParams(`value=${raw}`).get("value") ?? "";
}

/** `[start, nameEnd, end]` of each nonempty `&`-separated field. */
function* queryFields(
  query: string,
): IterableIterator<readonly [number, number, number]> {
  // The next "=" at or after the current field; the length when none is left.
  let equals = -1;
  let start = query.startsWith("?") ? 1 : 0;
  while (start < query.length) {
    const end = firstOf(query, "&", start);
    if (equals < start) {
      equals = query.indexOf("=", start);
      if (equals < 0) equals = query.length;
    }
    if (end > start) yield [start, Math.min(equals, end), end];
    start = end + 1;
  }
}

/** Decoded `[name, value]` pairs in order; with `selected`, only for those names. */
export function* iterateUrlQueryParameters(
  query: string,
  selected?: ReadonlyMap<string, unknown> | ReadonlySet<string>,
): IterableIterator<[string, string]> {
  for (const [start, nameEnd, end] of queryFields(query)) {
    const name = formComponent(query.slice(start, nameEnd));
    if (selected !== undefined && !selected.has(name)) continue;
    yield [name, formComponent(query.slice(nameEnd + 1, end))];
  }
}

/** One value per name; undefined when a repeated name decodes to different values. */
export function singleQueryValues(
  query: string | undefined,
): ReadonlyMap<string, string> | undefined {
  const values = new Map<string, string>();
  for (const [name, value] of iterateUrlQueryParameters(query ?? "")) {
    if (values.get(name) !== value && values.has(name)) return undefined;
    values.set(name, value);
  }
  return values;
}

/** Decoded names in order, repeats and empty names included; values stay undecoded. */
export function* parseUrlQueryParameterNames(
  query: string,
): IterableIterator<string> {
  for (const [start, nameEnd] of queryFields(query))
    yield formComponent(query.slice(start, nameEnd));
}

/** The segments after the first "/" at the selected zero-based positions. */
export function recordedPathSegments(
  path: string,
  indexes: Iterable<number>,
): ReadonlyMap<number, string> {
  const wanted = new Set<number>();
  for (const index of indexes)
    if (Number.isSafeInteger(index) && index >= 0) wanted.add(index);
  const segments = new Map<number, string>();
  let start = path.indexOf("/") + 1;
  for (let index = 0; wanted.size > 0 && start > 0; index++) {
    const slash = path.indexOf("/", start);
    if (wanted.delete(index))
      segments.set(index, path.slice(start, slash < 0 ? path.length : slash));
    start = slash + 1;
  }
  return segments;
}

/** Removes only the userinfo; a URL whose userinfo has no safe span is dropped whole. */
export function redactRecordedTransportUrl(value: string | null): {
  readonly url: string | null;
  readonly url_credentials_redacted: boolean;
} {
  if (value === null) return { url: null, url_credentials_redacted: false };
  // Leading padding is skipped to find credentials but kept in the result.
  const padding = value.length - value.trimStart().length;
  const { credentials } = parseRecordedTransportUrl(value.slice(padding));
  if (credentials === null)
    return { url: value, url_credentials_redacted: false };
  if (credentials === "ambiguous")
    return { url: null, url_credentials_redacted: true };
  return {
    url:
      value.slice(0, padding + credentials.start) +
      value.slice(padding + credentials.end),
    url_credentials_redacted: true,
  };
}
