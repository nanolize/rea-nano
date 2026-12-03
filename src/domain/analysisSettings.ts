type NumericSettingId =
  | "asar.max_header_bytes"
  | "asar.max_listing_bytes"
  | "artifact.member_count"
  | "ghidra.value_flow_max_operations"
  | "ghidra.value_flow_max_inputs_per_operation"
  | "ghidra.value_flow_max_edges"
  | "ghidra.startup_timeout_ms"
  | "hopper.startup_timeout_ms"
  | "jadx.operation_timeout_ms"
  | "regex.matching_deadline_ms"
  | "regex.worker_heap_request_mib"
  | "capture.decoder_old_generation_mib"
  | "capture.packet_json_expansion_bytes"
  | "javascript.analysis_timeout_ms"
  | "javascript.max_heap_mb"
  | "javascript.member_mutation_alias_states"
  | "wasm.command_timeout_ms"
  | "native.matching_representation_bytes"
  | "bridge.max_request_bytes"
  | "bridge.max_reply_bytes"
  | "browser.timeline_retained_bytes"
  | "debugger.command_deadline_ms"
  | "debugger.max_command_output_bytes"
  | "hopper.caller_scan_budget_ms"
  | "jeb.mcp_timeout_ms"
  | "kuna.project_timeout_ms"
  | "kuna.function_timeout_ms"
  | "pwntools.max_input_bytes"
  | "producer.output_bytes"
  | "windows.change_time_drift_ms"
  | "windows.change_time_settle_poll_ms"
  | "windows.change_time_settle_max_polls"
  | "zstd.max_frames"
  | "delivery.agent_result_budget_bytes"
  | "delivery.cli_retained_evidence_bytes";

/** Runtime policy overrides; null leaves Ghidra's own decompile default in force. */
export interface AnalysisSettingValues
  extends Readonly<Record<NumericSettingId, number>> {
  readonly "ghidra.decompile_timeout_seconds": number | null;
  readonly "ghidra.decompile_max_payload_mib": number | null;
}
export type AnalysisSettingId = keyof AnalysisSettingValues;

export interface AnalysisSettingsSnapshot {
  readonly revision: number;
  readonly overrides: Readonly<Partial<AnalysisSettingValues>>;
}

export type AnalysisSettingsReader = () => AnalysisSettingsSnapshot;

/** `runtime` settings change inside this process; `restart` ones keep their startup value. */
export type AnalysisSettingUpdateMode = "runtime" | "restart";

/** Limit facts supplied by the failing owner, never inferred from error prose. */
export interface AnalysisSettingLimit {
  readonly setting: AnalysisSettingId;
  readonly effective_value: number | null;
  readonly unit: "bytes" | "ms" | "seconds" | "MiB" | "count";
  readonly minimum: number;
  readonly maximum: number;
  readonly source?: "default" | "setting" | "runtime" | "request";
  readonly applies_at: "next_operation" | "next_worker" | "next_startup";
  readonly agent_editable: true;
  readonly scope: "rea-runtime";
  /** `parameter`: the value is adjustable through a per-call argument. */
  readonly update_mode: AnalysisSettingUpdateMode | "parameter";
  /** The reported effective value is the active one, so limit errors never set this. */
  readonly pending_restart: false;
  readonly required_value?: number;
  readonly parameter?: string;
}

/** The same limit for a caller whose REA runtime ends with one invocation. */
export interface AnalysisInvocationSettingLimit
  extends Omit<AnalysisSettingLimit, "applies_at" | "scope"> {
  readonly applies_at: "next_invocation";
  readonly scope: "rea-invocation";
  /** Launch-environment seed that a new invocation reads, when one exists. */
  readonly environment?: string;
}

/**
 * A limit controlled by a per-call request parameter or by an environment
 * variable read at startup, neither of which `update_analysis_settings`
 * changes. A limit without `control_kind` is an `AnalysisSettingLimit`.
 */
export type AnalysisControlLimit = {
  readonly effective_value: number;
  readonly unit: AnalysisSettingLimit["unit"];
  readonly minimum: number;
  readonly maximum: number;
  /** Value used when the control is omitted. */
  readonly default_value: number;
} & (
  | {
      readonly control_kind: "parameter";
      readonly parameter: string;
      readonly applies_at: "next_call";
      /** Smallest value that admits the refused request, when the producer measured it. */
      readonly required_value?: number;
    }
  | {
      readonly control_kind: "environment";
      readonly environment: string;
      readonly applies_at: "next_startup" | "next_invocation";
    }
);

export type AnalysisParameterLimit = Extract<
  AnalysisControlLimit,
  { readonly control_kind: "parameter" }
>;

export type AnalysisLimit = AnalysisSettingLimit | AnalysisControlLimit;
