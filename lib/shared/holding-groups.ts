export type HoldingGroupMode = "none" | "provider" | "assetClass";
export type GroupableHolding = { id: string; provider: string; assetClass: string; valueCzk: number; pnlCzk: number | null };
export type HoldingGroup<T> = {
  key: string; rows: T[]; count: number; valueCzk: number; positiveValueCzk: number;
  pnlCzk: number | null; unknownPnlCount: number;
};

/** Partition the already filtered/sorted rows. No merging by ticker or asset identity. */
export function groupHoldings<T extends GroupableHolding>(rows: readonly T[], mode: HoldingGroupMode): HoldingGroup<T>[] {
  const groups = new Map<string,HoldingGroup<T>>();
  for (const row of rows) {
    const key = mode === "none" ? "" : row[mode];
    let group = groups.get(key);
    if (!group) {
      group = {key,rows:[],count:0,valueCzk:0,positiveValueCzk:0,pnlCzk:0,unknownPnlCount:0};
      groups.set(key,group);
    }
    group.rows.push(row);
    group.count++;
    group.valueCzk += row.valueCzk;
    group.positiveValueCzk += Math.max(0,row.valueCzk);
    if (row.pnlCzk === null || !Number.isFinite(row.pnlCzk)) {
      group.unknownPnlCount++;
      group.pnlCzk = null;
    } else if (group.pnlCzk !== null) group.pnlCzk += row.pnlCzk;
  }
  // Group order follows the first matching row in the selected sort.
  return [...groups.values()];
}

/** Global row budget, not a separate page size for every group. Keep full subtotals. */
export function sliceHoldingGroups<T>(groups: readonly HoldingGroup<T>[], limit: number): HoldingGroup<T>[] {
  let remaining = Math.max(0,Math.floor(limit));
  const result: HoldingGroup<T>[] = [];
  for (const group of groups) {
    if (remaining <= 0) break;
    const rows = group.rows.slice(0,remaining);
    if (rows.length) result.push({...group,rows});
    remaining -= rows.length;
  }
  return result;
}
