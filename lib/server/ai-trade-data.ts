import type {DatabaseSync} from "node:sqlite";
import {parsePositionSymbol} from "../shared/ai-position-evidence.ts";
import {tradeActivityScope} from "../shared/trade-activity.ts";
import {buildSelectedTradeAnalysis,type SelectedTradeRow} from "../shared/ai-trade-evidence.ts";
/** Only exact ticker, two closed six-month windows, recorded buys/sells.
 * No individual trade rows, notes, account names or IDs leave this reader. */
export function readSelectedTradeEvidence(db:DatabaseSync,symbol:string,currentMonth:string){
 if(parsePositionSymbol(symbol)!==symbol)throw Error("Invalid symbol");
 const scope=tradeActivityScope(currentMonth,6);
 const rows=db.prepare(
  "WITH matched AS (SELECT id FROM assets WHERE symbol COLLATE NOCASE = ?), "+
  "identity AS (SELECT COUNT(*) AS assetCount FROM matched), "+
  "scoped AS (SELECT CASE WHEN substr(t.occurred_at,1,7) < ? THEN 'previous' ELSE 'recent' END AS period,t.kind, "+
  "CASE WHEN typeof(t.amount_czk) IN ('integer','real') AND abs(t.amount_czk)<=1e300 AND ((t.kind='buy' AND t.amount_czk<0) OR (t.kind='sell' AND t.amount_czk>0)) THEN abs(t.amount_czk) END AS knownAmount, "+
  "CASE WHEN typeof(t.quantity) IN ('integer','real') AND abs(t.quantity)<=1e300 AND t.quantity<>0 THEN abs(t.quantity) END AS knownQuantity "+
  "FROM transactions t JOIN matched m ON m.id=t.asset_id JOIN accounts a ON a.id=t.account_id CROSS JOIN identity i "+
  "WHERE i.assetCount=1 AND a.type IN ('brokerage','crypto','p2p') AND t.kind IN ('buy','sell') "+
  "AND t.occurred_at>=? AND t.occurred_at<? AND date(substr(t.occurred_at,1,10),'+0 days')=substr(t.occurred_at,1,10) "+
  "AND COALESCE(t.raw_json,'') NOT LIKE '%\"enrichmentOnly\":true%'), "+
  "aggregated AS (SELECT period AS window,kind,COUNT(*) AS count,COUNT(knownAmount) AS amountCount,COALESCE(SUM(knownAmount),0) AS knownCzk,COUNT(knownQuantity) AS quantityCount,COALESCE(SUM(knownQuantity),0) AS knownQuantity FROM scoped GROUP BY period,kind) "+
  "SELECT i.assetCount,g.* FROM identity i LEFT JOIN aggregated g ON 1=1 ORDER BY g.window,g.kind"
 ).all(symbol,scope.split,scope.from+"-01",scope.until+"-01") as unknown as (SelectedTradeRow&{assetCount:number})[];
 const assetCount=rows[0]?.assetCount??0;
 return buildSelectedTradeAnalysis(symbol,currentMonth,assetCount,rows.filter(r=>r.kind!==null));
}
