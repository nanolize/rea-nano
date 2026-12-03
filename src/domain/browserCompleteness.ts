import { z } from "zod";

import { compareUnicodeCodePoints } from "./unicodeCodePointOrder.js";

const sectionSchema = z.enum([
  "frames",
  "dom",
  "accessibility",
  "scripts",
  "script_sources",
  "resources",
  "network_requests",
  "network_initiators",
  "console_events",
  "console_text",
  "websocket_connections",
  "websocket_frames",
  "websocket_shapes",
  "json_body_shapes",
  "workers",
  "storage",
  "storage_keys",
  "metadata",
  "webmcp_tools",
  "screenshot",
  "source_maps",
  "timeline",
]);
type Section = z.infer<typeof sectionSchema>;

const exclusionSchema = z.object({
  section: sectionSchema,
  reason: z.enum([
    "disallowed_origin",
    "unsupported_url",
    "unattributed_origin",
    "not_approved",
    "out_of_target_scope",
    "unattributed_target",
    // Read from earlier captures only; producers now report unattributed_target.
    "unknown_target_relationship",
    "provider_unavailable",
    "invalid_protocol_value",
    "resource_budget_exhausted",
  ]),
  count: z.int().min(0).nullable(),
});
type Exclusion = z.infer<typeof exclusionSchema>;

const eventCount = z.int().min(0);
const droppedEventsSchema = z.object({
  scripts: eventCount,
  network_requests: eventCount,
  console_events: eventCount,
  websocket_connections: eventCount,
  websocket_frames: eventCount,
  webmcp_tools: eventCount,
  timeline_events: eventCount,
  total: eventCount,
});
type DroppedEvents = z.infer<typeof droppedEventsSchema>;
export type BrowserDroppedEventKind = Exclude<keyof DroppedEvents, "total">;

const conditionSchema = z.enum([
  "complete_within_window",
  "policy_filtered",
  "attach_limited",
  "truncated",
]);

/** What a bounded browser observation covers and what it left out. */
export const browserCompletenessSchema = z.object({
  status: conditionSchema,
  conditions: z.array(conditionSchema).min(1).max(3),
  policy_filtered_sections: z.array(sectionSchema),
  attach_limited_sections: z.array(sectionSchema),
  truncated_sections: z.array(sectionSchema),
  unavailable_sections: z.array(sectionSchema),
  excluded: z.array(exclusionSchema),
  dropped_events: droppedEventsSchema,
});

/**
 * Canonical completeness for one capture: sections sorted, exclusions ordered
 * by section then reason, and one status. Truncation outranks policy
 * filtering, which outranks an attach limit.
 */
export const classifyBrowserCompleteness = (input: {
  readonly policyFilteredSections: ReadonlySet<Section>;
  readonly attachLimitedSections: ReadonlySet<Section>;
  readonly truncatedSections: ReadonlySet<Section>;
  readonly unavailableSections: ReadonlySet<Section>;
  readonly excluded: readonly Exclusion[];
  readonly droppedEvents: Omit<DroppedEvents, "total">;
}): z.infer<typeof browserCompletenessSchema> => {
  const dropped = Object.values(input.droppedEvents);
  // Listed in the order conditions are reported.
  const conditions = (
    [
      [
        "attach_limited",
        input.attachLimitedSections.size + input.unavailableSections.size > 0,
      ],
      ["policy_filtered", input.policyFilteredSections.size > 0],
      [
        "truncated",
        input.truncatedSections.size > 0 || dropped.some((lost) => lost > 0),
      ],
    ] as const
  ).flatMap(([condition, met]) => (met ? [condition] : []));
  const sorted = (sections: ReadonlySet<Section>): Section[] =>
    [...sections].sort();
  return browserCompletenessSchema.parse({
    status:
      (["truncated", "policy_filtered"] as const).find((condition) =>
        conditions.includes(condition),
      ) ??
      conditions[0] ??
      "complete_within_window",
    conditions:
      conditions.length === 0 ? ["complete_within_window"] : conditions,
    policy_filtered_sections: sorted(input.policyFilteredSections),
    attach_limited_sections: sorted(input.attachLimitedSections),
    truncated_sections: sorted(input.truncatedSections),
    unavailable_sections: sorted(input.unavailableSections),
    excluded: [...input.excluded].sort(
      (left, right) =>
        compareUnicodeCodePoints(left.section, right.section) ||
        compareUnicodeCodePoints(left.reason, right.reason),
    ),
    dropped_events: {
      ...input.droppedEvents,
      total: dropped.reduce((sum, lost) => sum + lost, 0),
    },
  });
};
