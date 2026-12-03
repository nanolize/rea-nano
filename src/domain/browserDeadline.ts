import {
  MAX_NODE_TIMER_DELAY_MS,
  deadlineParameterLimit,
  timerDurationMsSchema,
} from "./analysisResourceLimits.js";
import type { AnalysisControlLimit } from "./analysisSettings.js";
import type { BrowserObservationOperation } from "./browserObservationErrors.js";

/** CDP command and WebSocket handshake deadline; discovery and cleanup are separate, fixed phases. */
export const DEFAULT_CDP_COMMAND_TIMEOUT_MS = 20_000;

/** Deadline for each loopback CDP discovery response. */
export const CDP_DISCOVERY_RESPONSE_TIMEOUT_MS = 10_000;

/** Cleanup time after a CDP runtime command, outside the command deadline. */
export const CDP_CLEANUP_GRACE_MS = 5_000;

export const webRuntimeCommandTimeoutSchema = timerDurationMsSchema
  .optional()
  .describe(
    `CDP WebSocket handshake and per-command response deadline in milliseconds (default ${DEFAULT_CDP_COMMAND_TIMEOUT_MS}). Omitted means ${DEFAULT_CDP_COMMAND_TIMEOUT_MS} and applies on the next call. deadlineExpired for a handshake or command is not the caller observation window, not the CDP discovery deadline (default ${CDP_DISCOVERY_RESPONSE_TIMEOUT_MS} ms, or discovery_timeout_ms where supported), and not the ${CDP_CLEANUP_GRACE_MS} ms cleanup grace. It also bounds passive script-source collection and the inspection/source-join phase that share this deadline. Does not raise the fixed protocol, retained-event, or source byte budgets, or the cleanup grace, which have no runtime override.`,
  );

export const browserDiscoveryTimeoutSchema = timerDurationMsSchema
  .optional()
  .describe(
    `Loopback CDP HTTP discovery per-response deadline and browser-socket handshake plus discovery (Browser.getVersion, Target.getTargets) deadline in milliseconds (default ${CDP_DISCOVERY_RESPONSE_TIMEOUT_MS}). Omitted means ${CDP_DISCOVERY_RESPONSE_TIMEOUT_MS} and applies on the next call. Separate from command_timeout_ms, the caller observation window, and the ${CDP_CLEANUP_GRACE_MS} ms cleanup grace. Does not raise the fixed HTTP discovery document or WebSocket protocol byte budgets, which have no runtime override.`,
  );

/** What to tell a caller about an expired browser deadline. */
interface BrowserDeadlineRecovery {
  readonly userMessage: string;
  readonly remediationAction: string;
  /** Present when the caller can select the deadline on the next call. */
  readonly limit?: AnalysisControlLimit;
}

/** Operations whose input takes discovery_timeout_ms; no other may advertise it. */
const DISCOVERY_TIMEOUT_OPERATIONS: readonly BrowserObservationOperation[] = [
  "list_browser_targets",
  "inspect_web_page",
  "analyze_web_bundle",
  "observe_web_session",
  "discover_webmcp_tools",
  "capture_web_screenshot",
];

/** Operations whose input takes command_timeout_ms; no other may advertise it. */
const COMMAND_TIMEOUT_OPERATIONS: readonly BrowserObservationOperation[] = [
  "inspect_web_page",
  "analyze_web_bundle",
  "observe_web_session",
  "observe_web_execution",
  "inspect_web_event_listeners",
  "discover_webmcp_tools",
  "capture_web_screenshot",
  "inspect_electron_page",
  "capture_browser_scenario",
];

const RETRY =
  "Applies on the next call. Allow execution, cleanup and delivery headroom in the outer MCP client deadline. Confirm outstanding work and cleanup before retrying.";

const increase = (key: string, timeoutMs: number, defaultMs: number): string =>
  timeoutMs < MAX_NODE_TIMER_DELAY_MS
    ? `Increase ${key} above ${timeoutMs} (integer milliseconds from 1 to ${MAX_NODE_TIMER_DELAY_MS}; omitted means ${defaultMs}).`
    : `${key} is already at the maximum ${MAX_NODE_TIMER_DELAY_MS} ms; do not increase it further.`;

/** State a fixed allowance, naming a control the caller might wrongly reach for. */
const noRuntimeOverride = (allowance: string, unrelatedControl?: string) =>
  `${allowance} This release has no runtime override.${
    unrelatedControl === undefined
      ? ""
      : ` ${unrelatedControl} does not raise it.`
  }`;

/** @param selectable Whether the operation's input takes command_timeout_ms. */
export const cdpCommandDeadlineRecovery = (
  timeoutMs: number,
  phase: "handshake" | "command" | "source-join",
  method?: string,
  selectable = true,
): BrowserDeadlineRecovery => {
  const budget = selectable
    ? `${timeoutMs} ms command_timeout_ms`
    : `fixed ${timeoutMs} ms`;
  const subject =
    phase === "handshake"
      ? `CDP WebSocket handshake exceeded its ${budget} deadline (deadlineExpired).`
      : phase === "source-join"
        ? `The inspection/source-join phase exceeded its ${budget} deadline (deadlineExpired).`
        : `CDP command ${method ?? "request"} exceeded its ${budget} response deadline (deadlineExpired).`;
  if (!selectable) {
    const fixed = noRuntimeOverride(
      `${subject} This is not the caller observation window and not the ${CDP_DISCOVERY_RESPONSE_TIMEOUT_MS} ms CDP discovery deadline.`,
    );
    return { userMessage: fixed, remediationAction: fixed };
  }
  return {
    userMessage: `${subject} This is not the caller observation window, not the ${CDP_DISCOVERY_RESPONSE_TIMEOUT_MS} ms CDP discovery deadline, and not the ${CDP_CLEANUP_GRACE_MS} ms cleanup grace.`,
    limit: deadlineParameterLimit(
      "command_timeout_ms",
      timeoutMs,
      DEFAULT_CDP_COMMAND_TIMEOUT_MS,
    ),
    remediationAction: `${increase("command_timeout_ms", timeoutMs, DEFAULT_CDP_COMMAND_TIMEOUT_MS)} ${RETRY} command_timeout_ms does not raise the CDP discovery deadline (default ${CDP_DISCOVERY_RESPONSE_TIMEOUT_MS} ms, or discovery_timeout_ms where supported), nor the fixed protocol, retained-event, or source byte budgets or the ${CDP_CLEANUP_GRACE_MS} ms cleanup grace, which have no runtime override.`,
  };
};

/** @param budgetDescription Names the fixed byte budget as the subject of a sentence. */
export const cdpDiscoveryTimeoutRecovery = (
  operation: BrowserObservationOperation,
  timeoutMs: number,
  phase: "response" | "browser-socket",
  budgetDescription: string,
): BrowserDeadlineRecovery => {
  const selectable = DISCOVERY_TIMEOUT_OPERATIONS.includes(operation);
  const subject = `CDP ${
    phase === "response" ? "discovery response" : "browser-socket discovery"
  } exceeded its ${timeoutMs} ms ${
    selectable ? "discovery_timeout_ms deadline (deadlineExpired)" : "deadline"
  }.`;
  const fixed = noRuntimeOverride(
    selectable
      ? `${budgetDescription} stays fixed.`
      : `${budgetDescription} and the ${timeoutMs} ms discovery deadline stay fixed.`,
    COMMAND_TIMEOUT_OPERATIONS.includes(operation)
      ? "command_timeout_ms"
      : undefined,
  );
  return selectable
    ? {
        userMessage: `${subject} This is not the caller observation window and not the ${CDP_CLEANUP_GRACE_MS} ms cleanup grace. ${fixed}`,
        remediationAction: `${increase("discovery_timeout_ms", timeoutMs, CDP_DISCOVERY_RESPONSE_TIMEOUT_MS)} ${RETRY} ${fixed}`,
        limit: deadlineParameterLimit(
          "discovery_timeout_ms",
          timeoutMs,
          CDP_DISCOVERY_RESPONSE_TIMEOUT_MS,
        ),
      }
    : { userMessage: `${subject} ${fixed}`, remediationAction: fixed };
};

export const cdpCleanupGraceExpired = (): string =>
  noRuntimeOverride(
    `CDP runtime cleanup exceeded its ${CDP_CLEANUP_GRACE_MS} ms cleanup grace.`,
    "command_timeout_ms",
  );
