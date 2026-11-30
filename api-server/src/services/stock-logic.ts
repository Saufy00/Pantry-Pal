export type ItemStatus = "in_stock" | "low" | "out";

/**
 * Applies a quantity delta and derives the resulting status.
 * - Quantity never drops below 0; non-numeric quantity counts as 0.
 * - Status only auto-changes when the item has a minThreshold; otherwise the
 *   current status is kept.
 */
export function computeQuantityChange<S extends string>(
  item: { quantity: string | null; minThreshold: number | null | undefined; status: S },
  delta: number,
): { quantity: number; status: S | ItemStatus } {
  const current = parseFloat(item.quantity ?? "0") || 0;
  const next = Math.max(0, current + delta);

  let status: S | ItemStatus = item.status;
  if (item.minThreshold !== null && item.minThreshold !== undefined) {
    if (next <= 0) status = "out";
    else if (next <= item.minThreshold) status = "low";
    else status = "in_stock";
  }
  return { quantity: next, status };
}

export type StatusCounts = { total: number; inStock: number; low: number; out: number };

/** Groups (key, status, count) rows into per-key status totals. */
export function groupStatusCounts<K extends string>(
  rows: { key: string; status: string; count: number }[],
  keyName: K,
): ({ [P in K]: string } & StatusCounts)[] {
  const map = new Map<string, StatusCounts>();
  for (const row of rows) {
    if (!map.has(row.key)) map.set(row.key, { total: 0, inStock: 0, low: 0, out: 0 });
    const c = map.get(row.key)!;
    c.total += row.count;
    if (row.status === "in_stock") c.inStock += row.count;
    if (row.status === "low") c.low += row.count;
    if (row.status === "out") c.out += row.count;
  }
  return Array.from(map.entries()).map(
    ([key, counts]) => ({ [keyName]: key, ...counts }) as { [P in K]: string } & StatusCounts,
  );
}
