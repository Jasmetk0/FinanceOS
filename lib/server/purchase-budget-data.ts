import type { DatabaseSync } from "node:sqlite";
import {createRevisionReadCache} from "./revision-read-cache.ts";
import type { BudgetData } from "../shared/position-budgets";

/** Aggregate only recorded buy cash amounts, not current prices, cost basis or net buys. */
export function readPurchaseBudgetData(db:DatabaseSync):BudgetData {
  const rows=db.prepare(`
    WITH buys AS MATERIALIZED (
      SELECT asset_id, COUNT(*) AS buy_count,
        SUM(CASE WHEN amount_czk < 0 AND amount_czk >= -1e300 THEN -amount_czk ELSE 0 END) AS known_buy_czk,
        SUM(CASE WHEN amount_czk < 0 AND amount_czk >= -1e300 THEN 0 ELSE 1 END) AS unpriced_buy_count
      FROM transactions WHERE kind='buy' GROUP BY asset_id
    ), current_holdings AS (
      SELECT asset_id, SUM(market_value_czk) AS market_czk,
        SUM(CASE WHEN market_value_czk IS NULL OR market_value_czk < 0 OR market_value_czk > 1e300 THEN 1 ELSE 0 END) AS invalid_count
      FROM holdings GROUP BY asset_id
    )
    SELECT 0 AS diagnostic, a.id, a.symbol, a.name, a.provider,
      COALESCE(b.buy_count,0) AS buy_count, COALESCE(b.known_buy_czk,0) AS known_buy_czk,
      COALESCE(b.unpriced_buy_count,0) AS unpriced_buy_count,
      CASE WHEN h.invalid_count=0 THEN h.market_czk ELSE NULL END AS market_czk
    FROM assets a
    LEFT JOIN buys b ON b.asset_id=a.id
    LEFT JOIN current_holdings h ON h.asset_id=a.id
    WHERE b.asset_id IS NOT NULL OR h.asset_id IS NOT NULL
    UNION ALL
    SELECT 1, NULL, NULL, NULL, NULL, buy_count, 0, 0, NULL
    FROM buys WHERE asset_id IS NULL
    ORDER BY diagnostic, symbol, id
  `).all();
  // Both the assigned and unassigned diagnostics now use the same materialized
  // grouping of buy transactions. Missing asset references are not reassigned.
  const missing=rows.find(row=>row.diagnostic===1);
  return {unassignedBuyCount:Number(missing?.buy_count??0),positions:rows.filter(r=>r.diagnostic===0).map(r=>({
    assetId:String(r.id),symbol:String(r.symbol),name:String(r.name),provider:String(r.provider),
    buyCount:Number(r.buy_count),knownBuyCzk:Number(r.known_buy_czk),unpricedBuyCount:Number(r.unpriced_buy_count),
    marketCzk:r.market_czk===null?null:Number(r.market_czk),
  }))};
}

// The purchase budget has no calendar-dependent fields. Invalidate on any
// SQLite revision change using the shared read-cache policy; no schema change.
const cachedPurchaseBudgetData=createRevisionReadCache(readPurchaseBudgetData);
export function readCachedPurchaseBudgetData(db:DatabaseSync):BudgetData {
  return cachedPurchaseBudgetData(db,"purchase-budget-v1");
}
