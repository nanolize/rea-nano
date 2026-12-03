import { z } from "zod";

import { webTextArtifactSchema } from "./webContentArtifact.js";

const count = z.number().int().min(0);

/**
 * Zero-based UTF-16 column as CDP reports it. Chrome reports a negative start
 * column for some inline scripts, which is kept although it locates nothing.
 */
export const cdpResourceColumnSchema = z.int();

/** `node_value_length_unit` applies to every node. */
export const cdpDomSnapshotSchema = z.object({
  total_nodes: z.int().min(0),
  node_value_length_unit: z
    .enum(["utf16-code-units", "utf8-bytes"])
    .describe("Unit for all node_value_length values."),
  nodes: z.array(
    z.object({
      index: count,
      parent_index: z.number().int().min(-1),
      node_type: count,
      node_name: z.string(),
      node_value_length: count.describe(
        "Length in the enclosing DOM snapshot's node_value_length_unit.",
      ),
      attribute_names: z.array(z.string()),
    }),
  ),
});

export const cdpScriptSourceSchema = z.discriminatedUnion("included", [
  z.object({ included: z.literal(false), reason: z.string() }),
  z.object({ included: z.literal(true), artifact: webTextArtifactSchema }),
]);

export const cdpScriptMetadataSchema = z.object({
  cdp_hash: z
    .string()
    .nullable()
    .describe("Producer-reported script hash; null when unavailable."),
  length: count
    .nullable()
    .describe("Producer-reported script length; null when unavailable."),
  is_module: z
    .boolean()
    .nullable()
    .describe(
      "Producer-reported module classification; null when unavailable.",
    ),
  language: z.string().nullable(),
});
