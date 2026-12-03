/**
 * Whether the URL spells a query or fragment, an empty one included, which
 * `search` and `hash` cannot tell from an absent one.
 */
export function urlDeclaresQueryOrFragment(url: URL): boolean {
  return /[?#]/u.test(url.href);
}
