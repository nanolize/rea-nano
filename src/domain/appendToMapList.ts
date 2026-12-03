/** Appends in place, so readers holding the key's array see the new value. */
export function appendToMapList<Key, Value>(
  map: Map<Key, Value[]>,
  key: NoInfer<Key>,
  value: NoInfer<Value>,
): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}
