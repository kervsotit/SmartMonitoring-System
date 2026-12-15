// Composed charts can include the same series once for its filled area and
// again for its line. Keep the last entry, which carries the line's label and
// color, so tooltips show each data series only once.
export function uniqueTooltipEntries(payload = []) {
  const entries = new Map();
  for (const entry of payload) {
    if (entry?.dataKey != null) entries.set(entry.dataKey, entry);
  }
  return [...entries.values()];
}
