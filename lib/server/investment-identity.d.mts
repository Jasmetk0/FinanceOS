import type { DatabaseSync } from "node:sqlite";

export function selectInvestmentAsset(
  db: DatabaseSync,
  symbolInput: string,
  preferredAssetId?: string,
): { selected: Record<string, unknown>; candidates: Record<string, unknown>[] } | null;

export function completeInvestmentPnl(
  holdings: readonly { unrealizedPnlCzk: number | null }[],
): number | null;
