import { z } from "zod";

import {
  browserDiscoveryTimeoutSchema,
  webRuntimeCommandTimeoutSchema,
} from "./browserDeadline.js";
import {
  parseRecordedTransportUrl,
  parseUrlQueryParameterNames,
} from "./recordedTransportUrl.js";
import {
  unknownTarget,
  type UnknownTargetIdentity,
  type UrlTargetIdentity,
} from "./targetIdentity.js";
import { urlDeclaresQueryOrFragment } from "./urlComponents.js";

const hasUserInfo = (url: URL): boolean =>
  url.username !== "" || url.password !== "";

const refuse = (context: z.RefinementCtx, message: string): never => {
  context.addIssue({ code: "custom", message });
  return z.NEVER;
};

/** One exact HTTP(S) origin, normalized; the scope of a browser observation. */
export const browserOriginSchema = z
  .string()
  .min(1)
  .transform((value, context) => {
    const url = URL.parse(value);
    return url !== null &&
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.hostname.includes("*") &&
      !hasUserInfo(url) &&
      url.pathname === "/" &&
      !urlDeclaresQueryOrFragment(url)
      ? url.origin
      : refuse(
          context,
          "Expected one exact HTTP(S) origin without a path or wildcard",
        );
  });

/** An origin already in the form `browserOriginSchema` produces. */
export const recordedBrowserOriginSchema = z
  .string()
  .superRefine((value, context) => {
    const origin = browserOriginSchema.safeParse(value);
    if (!origin.success || origin.data !== value)
      context.addIssue({
        code: "custom",
        message: "Expected one canonical HTTP(S) origin",
      });
  });

const HTTP_ENDPOINT_MESSAGE =
  "CDP endpoint must be an explicit-port HTTP URL on 127.0.0.1 or ::1";
const BROWSER_SOCKET_PATH = "/devtools/browser/";
/** The socket identifier gates access to the browser, so records omit it. */
const REDACTED_BROWSER_SOCKET_PATH = `${BROWSER_SOCKET_PATH}[REDACTED]`;

/**
 * Scheme, host and port of a literal loopback endpoint, or undefined when the
 * spelling omits the port: URL.port and URL.origin erase an explicit default.
 */
const loopbackAuthority = (value: string, url: URL): string | undefined => {
  // URL spells an IPv6 hostname in brackets.
  if (
    !["127.0.0.1", "[::1]", "::1"].includes(url.hostname) ||
    hasUserInfo(url) ||
    urlDeclaresQueryOrFragment(url)
  )
    return undefined;
  const authority = /^[a-z][a-z0-9+.-]*:\/\/([^/?#\\]*)/iu.exec(value)?.[1];
  const port = /:([0-9]+)$/u.exec(authority ?? "")?.[1];
  return port === undefined
    ? undefined
    : `${url.protocol}//${url.hostname}:${Number(port)}`;
};

/** The origin of a loopback CDP HTTP discovery endpoint. */
const httpDiscoveryOrigin = (value: string, url: URL): string | undefined =>
  url.protocol === "http:" && url.pathname === "/"
    ? loopbackAuthority(value, url)
    : undefined;

/** The authority of a loopback CDP browser WebSocket with a one-segment identifier. */
const browserSocketAuthority = (value: string, url: URL): string | undefined =>
  url.protocol === "ws:" &&
  /^\/devtools\/browser\/[^/]+$/u.test(url.pathname)
    ? loopbackAuthority(value, url)
    : undefined;

/** A loopback CDP HTTP endpoint, as its explicit-port origin. */
export const browserEndpointSchema = z
  .string()
  .min(1)
  .transform((value, context) => {
    const url = URL.parse(value);
    return (
      (url === null ? undefined : httpDiscoveryOrigin(value, url)) ??
      refuse(context, HTTP_ENDPOINT_MESSAGE)
    );
  });

/** A passive-observation endpoint; a browser socket skips HTTP discovery. */
interface BrowserObservationEndpoint {
  readonly transport: "http_discovery" | "browser_websocket";
  readonly url: string;
  /** `url` without any socket identifier. */
  readonly recorded: string;
}

export const browserObservationEndpointSchema = z
  .string()
  .min(1)
  .describe(
    "Literal loopback CDP endpoint: http://127.0.0.1:PORT, or ws://127.0.0.1:PORT/devtools/browser/ID.",
  )
  .transform((value, context): BrowserObservationEndpoint => {
    const url = URL.parse(value);
    // The refusals name the accepted forms and never echo the value.
    if (url === null)
      return refuse(
        context,
        "CDP endpoint must be a literal loopback URL: http://127.0.0.1:PORT, or ws://127.0.0.1:PORT/devtools/browser/ID",
      );
    const origin = httpDiscoveryOrigin(value, url);
    if (origin !== undefined)
      return { transport: "http_discovery", url: origin, recorded: origin };
    const authority = browserSocketAuthority(value, url);
    if (authority !== undefined)
      return {
        transport: "browser_websocket",
        url: `${authority}${url.pathname}`,
        recorded: `${authority}${REDACTED_BROWSER_SOCKET_PATH}`,
      };
    return refuse(
      context,
      url.protocol === "ws:"
        ? "CDP browser WebSocket must be ws://127.0.0.1:PORT/devtools/browser/ID or ws://[::1]:PORT/devtools/browser/ID"
        : HTTP_ENDPOINT_MESSAGE,
    );
  });

/** The `recorded` form of a passive-observation endpoint. */
export const recordedBrowserObservationEndpointSchema = z
  .string()
  .min(1)
  .refine(
    (value) => {
      const url = URL.parse(value);
      return (
        url !== null &&
        (httpDiscoveryOrigin(value, url) !== undefined ||
          (browserSocketAuthority(value, url) !== undefined &&
            url.pathname === REDACTED_BROWSER_SOCKET_PATH))
      );
    },
    {
      message:
        "Recorded CDP endpoint must be a loopback HTTP origin or a redacted browser WebSocket URL",
    },
  );

const browserInput = {
  cdp_endpoint: browserObservationEndpointSchema,
  allowed_origins: z
    .array(browserOriginSchema)
    .transform((origins) => [...new Set(origins)].sort())
    .default([]),
  discovery_timeout_ms: browserDiscoveryTimeoutSchema,
};

/** Discovery runs no target command, so this input takes no command_timeout_ms. */
export const listBrowserTargetsInputSchema = z.strictObject(browserInput);

const flag = z.boolean().default(false);

export const inspectWebPageInputSchema = z
  .strictObject({
    ...browserInput,
    target_id: z.string().min(1),
    command_timeout_ms: webRuntimeCommandTimeoutSchema,
    observation_ms: z.int().min(0).default(500),
    include_accessibility_text: flag,
    include_console_text: flag,
    include_json_body_shapes: flag,
    include_websocket_shapes: flag,
    include_storage_keys: flag,
    include_storage_fingerprints: flag,
    include_script_sources: flag,
  })
  .superRefine((input, context) => {
    if (input.include_storage_fingerprints && !input.include_storage_keys)
      context.addIssue({
        code: "custom",
        path: ["include_storage_fingerprints"],
        message: "Storage fingerprints require storage key capture",
      });
  });

interface SanitizedBrowserUrl {
  url: string;
  origin: string | null;
  query_parameter_names: string[];
  redacted: boolean;
}

/** The URL with only its userinfo removed, or undefined when it does not parse. */
const sanitizeParsedUrl = (value: string): SanitizedBrowserUrl | undefined => {
  const parsed = URL.parse(value);
  if (parsed === null) return undefined;
  const redacted = hasUserInfo(parsed);
  const origin = parsed.origin === "null" ? null : parsed.origin;
  const query_parameter_names = [...parseUrlQueryParameterNames(parsed.search)];
  let url = value;
  if (redacted) {
    const { credentials } = parseRecordedTransportUrl(value);
    if (credentials === null || credentials === "ambiguous") {
      // No raw span is safe to cut, so the normalized spelling is used.
      parsed.username = "";
      parsed.password = "";
      url = parsed.href;
    } else
      url = value.slice(0, credentials.start) + value.slice(credentials.end);
  }
  return { url, origin, query_parameter_names, redacted };
};

/** Keep the URL as spelled, without userinfo credentials. */
export const sanitizeBrowserUrl = (value: string): SanitizedBrowserUrl =>
  sanitizeParsedUrl(value) ?? {
    url: value,
    origin: null,
    query_parameter_names: [],
    redacted: false,
  };

/**
 * The identity of the live document a browser provider reported. A value
 * that is not a URL, such as the placeholder for a document outside the
 * selected origins, identifies nothing.
 */
export const browserUrlTargetIdentity = (
  value: string,
): UrlTargetIdentity | UnknownTargetIdentity => {
  const sanitized = sanitizeParsedUrl(value);
  return sanitized === undefined
    ? unknownTarget("not-observed")
    : { kind: "url", url: sanitized.url, origin: sanitized.origin };
};

export const sanitizeEndpointCandidate = (value: string): string =>
  sanitizeBrowserUrl(value).url;
