import { isIPv6 } from "node:net";
import { z } from "zod";

/** The URL hostname of a complete host name or IP; undefined when it carries any URL component. */
export function normalizeHttpHostname(host: string): string | undefined {
  const bare =
    host.at(0) === "[" && host.at(-1) === "]" ? host.slice(1, -1) : host;
  const ipv6 = isIPv6(bare);
  // The URL parser would silently drop userinfo, paths and default ports.
  if (/[\s\x00-\x1F\x7F%\x2F\x5C?#@]/u.test(host)) return undefined;
  if (!ipv6 && host.includes(":")) return undefined;
  return URL.parse(`http://${ipv6 ? `[${bare}]` : host}`)?.hostname;
}

export const httpHostnameSchema = z
  .string()
  .transform((source, context) => {
    const hostname = normalizeHttpHostname(source);
    if (hostname !== undefined) return hostname;
    context.addIssue({
      code: "custom",
      message:
        "Expected a host name or IP address without URL components or ports",
    });
    return z.NEVER;
  })
  .brand<"HttpHostname">();

export type HttpHostname = z.infer<typeof httpHostnameSchema>;
