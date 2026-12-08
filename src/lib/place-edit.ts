export function mergeLocations<T extends { id: string }>(existing: T[], loc: T): T[] {
  if (!loc.id || !existing.some((item) => item.id === loc.id)) return [...existing, loc];
  return existing.map((item) => (item.id === loc.id ? loc : item));
}
