import { z } from "zod";
import type { AnalysisControlLimit } from "./analysisSettings.js";

// Admission limits shared by environment parsing and runtime tools. Maxima
// are REA policy unless a comment names the host or format bound behind them.

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

/** Node's single-string ceiling, in UTF-16 code units. */
const NODE_MAX_STRING_LENGTH = 536_870_888;

/** Largest delay Node schedules exactly; a larger `setTimeout` delay fires after 1 ms. */
export const MAX_NODE_TIMER_DELAY_MS = 2147483647;

/** Zero is not a deadline. */
export const TIMER_DURATION_MINIMUM_MS = 1;

export const timerDurationMsSchema = z
  .int()
  .min(TIMER_DURATION_MINIMUM_MS)
  .max(MAX_NODE_TIMER_DELAY_MS);

export function deadlineParameterLimit(
  parameter: string,
  timeoutMs: number,
  defaultMs: number,
): AnalysisControlLimit {
  return {
    control_kind: "parameter",
    parameter,
    effective_value: timeoutMs,
    unit: "ms",
    minimum: 1,
    maximum: MAX_NODE_TIMER_DELAY_MS,
    default_value: defaultMs,
    applies_at: "next_call",
  };
}

// ASAR: the header is one in-memory string, so its maximum stays well below
// Node's string ceiling. Listing accounting only has to stay exact.
export const DEFAULT_ASAR_MAX_HEADER_BYTES = 16 * MIB;
export const MAXIMUM_ASAR_MAX_HEADER_BYTES = 256 * MIB;
export const DEFAULT_ASAR_MAX_LISTING_BYTES = 64 * MIB;
export const MAXIMUM_ASAR_MAX_LISTING_BYTES = Number.MAX_SAFE_INTEGER;

// Ghidra: bridge counters and its millisecond delays are Java signed ints, and
// the decompile payload in MiB is shifted by 20 into one.
export const DEFAULT_GHIDRA_VALUE_FLOW_MAX_OPERATIONS = 3000;
export const DEFAULT_GHIDRA_VALUE_FLOW_MAX_INPUTS_PER_OPERATION = 64;
export const DEFAULT_GHIDRA_VALUE_FLOW_MAX_EDGES = 12000;
export const MAXIMUM_GHIDRA_VALUE_FLOW_RECORDS = 2147483647;
export const MAXIMUM_GHIDRA_DECOMPILE_PAYLOAD_MIB = 2047;
export const DEFAULT_GHIDRA_STARTUP_TIMEOUT_MS = 330000;
export const MAX_GHIDRA_DECOMPILE_TIMEOUT_SECONDS = Math.floor(
  MAX_NODE_TIMER_DELAY_MS / 1000,
);

// JavaScript member mutation: each alias state retains roughly 1 to 2 KiB, so
// the maximum matches the largest 16 GiB worker heap.
export const DEFAULT_JAVASCRIPT_MEMBER_MUTATION_ALIAS_STATES = 524288;
export const MAXIMUM_JAVASCRIPT_MEMBER_MUTATION_ALIAS_STATES = 8388608;

export const DEFAULT_NATIVE_MATCHING_REPRESENTATION_BYTES = 96 * MIB;
export const MAXIMUM_NATIVE_MATCHING_REPRESENTATION_BYTES = GIB;

export const DEFAULT_HOPPER_STARTUP_TIMEOUT_MS = 120000;
/** Wall-clock budget of one caller-scan reconciliation; the first page always runs. */
export const DEFAULT_HOPPER_CALLER_SCAN_BUDGET_MS = 2000;
export const MINIMUM_HOPPER_CALLER_SCAN_BUDGET_MS = 1;

// MCP tools/list pages: FastMCP's default SSE event cap is the maximum, and
// the default leaves 128 KiB of it for framing.
export const DEFAULT_MCP_TOOLS_LIST_PAGE_BYTES = 917504;
export const MINIMUM_MCP_TOOLS_LIST_PAGE_BYTES = 1;
export const MAXIMUM_MCP_TOOLS_LIST_PAGE_BYTES = 1048576;

// Regex worker: below 7 MiB a trivial match runs out of memory on supported Node.
export const DEFAULT_REGEX_MATCHING_DEADLINE_MS = 5000;
export const DEFAULT_REGEX_WORKER_HEAP_REQUEST_MIB = 128;
export const MINIMUM_REGEX_WORKER_HEAP_REQUEST_MIB = 7;
export const MAXIMUM_REGEX_WORKER_HEAP_REQUEST_MIB = 16384;

// Capture decoder: an old generation below the fixed semi-space aborts Node
// at isolate startup, so the semi-space is the setting's floor.
export const DEFAULT_CAPTURE_DECODER_OLD_GENERATION_MIB = 192;
export const CAPTURE_DECODER_SEMI_SPACE_MIB = 8;
export const MAXIMUM_CAPTURE_DECODER_OLD_GENERATION_MIB = 16384;

export const DEFAULT_JADX_OPERATION_TIMEOUT_MS = 120000;

export const DEFAULT_DEBUGGER_COMMAND_DEADLINE_MS = 120000;
export const MINIMUM_DEBUGGER_COMMAND_DEADLINE_MS = 1;
export const DEFAULT_DEBUGGER_MAX_SESSIONS = 8;
export const MINIMUM_DEBUGGER_MAX_SESSIONS = 1;
export const MAXIMUM_DEBUGGER_MAX_SESSIONS = 64;
export const DEFAULT_DEBUGGER_MAX_PENDING_COMMANDS = 16;
export const MINIMUM_DEBUGGER_MAX_PENDING_COMMANDS = 1;
export const MAXIMUM_DEBUGGER_MAX_PENDING_COMMANDS = 256;
export const DEFAULT_DEBUGGER_MAX_COMMAND_OUTPUT_BYTES = 16 * MIB;
export const MINIMUM_DEBUGGER_MAX_COMMAND_OUTPUT_BYTES = 1;
/**
 * Evidence hashing stringifies the retained output as one string: every byte
 * may become a six-unit `\uXXXX` escape, and 1 MiB is left for the document.
 */
export const MAXIMUM_DEBUGGER_MAX_COMMAND_OUTPUT_BYTES = Math.floor(
  (NODE_MAX_STRING_LENGTH - MIB) / 6,
);
/** Reserved for debugger control replies, which a lower output cap must not truncate. */
export const DEBUGGER_CONTROL_REPLY_BYTES = 16 * MIB;

// Bridge (Hopper, Ghidra, Cutter): the request floor admits the handshake,
// the reply floor a full inventory page; maxima follow Node's string ceiling.
export const DEFAULT_BRIDGE_MAX_REQUEST_BYTES = 16 * MIB;
export const MINIMUM_BRIDGE_MAX_REQUEST_BYTES = 7464;
export const MAXIMUM_BRIDGE_MAX_REQUEST_BYTES = NODE_MAX_STRING_LENGTH - 1;
export const DEFAULT_BRIDGE_MAX_REPLY_BYTES = 256 * MIB;
export const MINIMUM_BRIDGE_MAX_REPLY_BYTES = MIB;
export const MAXIMUM_BRIDGE_MAX_REPLY_BYTES = NODE_MAX_STRING_LENGTH;

export const DEFAULT_JEB_MCP_TIMEOUT_MS = 60000;

export const DEFAULT_KUNA_PROJECT_TIMEOUT_MS = 30 * 60 * 1000;
export const DEFAULT_KUNA_FUNCTION_TIMEOUT_MS = 120000;

export const DEFAULT_PWNTOOLS_MAX_INPUT_BYTES = 32 * MIB;
export const MAXIMUM_PWNTOOLS_MAX_INPUT_BYTES = GIB;

/**
 * Estimated object graph of `tshark -T json` output, charged at up to 130
 * bytes per code unit. The default sits above any admissible output, so the
 * budget refuses only when an operator lowers it.
 */
export const DEFAULT_CAPTURE_PACKET_JSON_EXPANSION_BYTES = 128 * GIB;
export const MINIMUM_CAPTURE_PACKET_JSON_EXPANSION_BYTES = MIB;
export const MAXIMUM_CAPTURE_PACKET_JSON_EXPANSION_BYTES = 128 * GIB;

export const DEFAULT_WINDOWS_CHANGE_TIME_DRIFT_MS = 2000;
export const MAXIMUM_WINDOWS_CHANGE_TIME_DRIFT_MS = 60000;
export const DEFAULT_WINDOWS_CHANGE_TIME_SETTLE_POLL_MS = 25;
export const MAXIMUM_WINDOWS_CHANGE_TIME_SETTLE_POLL_MS = 1000;
export const DEFAULT_WINDOWS_CHANGE_TIME_SETTLE_MAX_POLLS = 40;
export const MAXIMUM_WINDOWS_CHANGE_TIME_SETTLE_MAX_POLLS = 1000;

export const DEFAULT_ZSTD_MAX_FRAMES = 4096;
export const MINIMUM_ZSTD_MAX_FRAMES = 1;
export const MAXIMUM_ZSTD_MAX_FRAMES = 65536;

// Inline JSON of one tool result. A delivery budget, not an admission limit:
// an over-budget result is delivered as a summary with a cursor.
export const DEFAULT_AGENT_RESULT_BUDGET_BYTES = 32768;
export const MINIMUM_AGENT_RESULT_BUDGET_BYTES = 4096;
export const MAXIMUM_AGENT_RESULT_BUDGET_BYTES = 10 * MIB;

/** Armed `observe_web_session` timeline rows. */
export const DEFAULT_BROWSER_TIMELINE_RETAINED_BYTES = 8 * MIB;
export const MINIMUM_BROWSER_TIMELINE_RETAINED_BYTES = 1;
export const MAXIMUM_BROWSER_TIMELINE_RETAINED_BYTES = Number.MAX_SAFE_INTEGER;

// Per-user cache that keeps over-budget CLI results recoverable; 0 turns it off.
export const DEFAULT_CLI_RETAINED_EVIDENCE_BYTES = 256 * MIB;
export const MINIMUM_CLI_RETAINED_EVIDENCE_BYTES = 0;
export const MAXIMUM_CLI_RETAINED_EVIDENCE_BYTES = 64 * GIB;
export const CLI_RETAINED_EVIDENCE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
