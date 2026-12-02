/**
 * Select a single stored instrument, never infer security identity from
 * a display ticker. Legacy symbol-only links choose the largest current
 * holding (with deterministic ties), but a supplied ID must match exactly.
 */
export function selectInvestmentAsset(db, symbolInput, preferredAssetId) {
  const symbol = String(symbolInput).trim().toUpperCase();
  if (!symbol) return null;
  const candidates = db.prepare(`
    SELECT a.id, a.provider, a.external_id, a.symbol, a.name, a.asset_class,
      a.currency, a.raw_json, a.isin, a.listing_symbol,
      COALESCE((SELECT SUM(h.market_value_czk) FROM holdings h WHERE h.asset_id = a.id), 0) AS held_value
    FROM assets a WHERE UPPER(a.symbol) = ?
    ORDER BY held_value DESC, a.provider ASC, a.id ASC
  `).all(symbol);
  if (!candidates.length) return null;
  const selected = preferredAssetId === undefined
    ? candidates[0]
    : candidates.find(row => row.id === preferredAssetId);
  if (!selected) return null;
  return { selected, candidates };
}

/** Unknown holding P/L cannot be reported as a complete zero/partial sum. */
export function completeInvestmentPnl(holdings) {
  if (holdings.some(row => row.unrealizedPnlCzk === null ||
      !Number.isFinite(row.unrealizedPnlCzk))) return null;
  return holdings.reduce((sum,row) => sum + row.unrealizedPnlCzk,0);
}
