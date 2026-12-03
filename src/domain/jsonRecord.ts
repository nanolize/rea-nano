import { z } from "zod";
import { jsonObjectSchema, type JsonValue } from "./jsonValue.js";

export function jsonRecordSchema<Value extends JsonValue>(
  valueSchema: z.ZodType<Value>,
  keySchema: z.ZodString = z.string(),
) {
  const schema = jsonObjectSchema.transform(
    (value, context): Record<string, Value> => {
      const entries: [string, Value][] = [];
      let valid = true;
      for (const [key, entry] of Object.entries(value)) {
        const parsedKey = keySchema.safeParse(key);
        if (!parsedKey.success) {
          valid = false;
          context.addIssue({
            code: "invalid_key",
            origin: "record",
            issues: parsedKey.error.issues,
            path: [key],
          });
          continue;
        }
        const parsedEntry = valueSchema.safeParse(entry);
        if (parsedEntry.success) {
          entries.push([parsedKey.data, parsedEntry.data]);
          continue;
        }
        valid = false;
        for (const issue of parsedEntry.error.issues)
          context.addIssue({ ...issue, path: [key, ...issue.path] });
      }
      return valid ? Object.fromEntries(entries) : z.NEVER;
    },
  );
  const advertised = z.record(keySchema, valueSchema);
  // Zod rebuilds a clone from its definition alone, so the JSON Schema
  // projection is installed by the constructor to survive `.describe()` etc.
  const JsonRecord = z.core.$constructor<typeof schema>(
    "JsonRecord",
    (instance, definition) => {
      z.ZodPipe.init(instance, definition);
      instance._zod.processJSONSchema = (context, json, params) =>
        advertised._zod.processJSONSchema!(context, json, params);
    },
  );
  return new JsonRecord(schema._zod.def);
}
