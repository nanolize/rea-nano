import { z } from "zod";

import { normalizeHttpHostname } from "./httpHostname.js";
import { declaredByPatterns } from "./schemaConstraints.js";

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
/** A compose service name is one DNS label, at most 63 octets on the wire. */
const MAX_LENGTH = 63;
const WINDOWS_DEVICE_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/u;
/** A single label of this form is parsed by URL as an IPv4 address. */
const NUMERIC_HOSTNAME = /^(?:[0-9]+|0x[0-9a-f]*)$/u;

/** A name usable unchanged as a folder, a local id and an HTTP service hostname. */
export const portableBundleNameSchema = declaredByPatterns(
  z.string().regex(KEBAB_CASE).max(MAX_LENGTH),
  (name) =>
    KEBAB_CASE.test(name) &&
    name.length <= MAX_LENGTH &&
    !WINDOWS_DEVICE_NAME.test(name) &&
    normalizeHttpHostname(name) === name,
  // The hostname check also refuses names that both exclusions admit.
  { excludes: [WINDOWS_DEVICE_NAME, NUMERIC_HOSTNAME], relation: "wider" },
  {
    message: `Expected a kebab-case label of at most ${MAX_LENGTH} characters, excluding Windows device names, that remains unchanged as an HTTP service hostname`,
  },
);
