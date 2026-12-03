import type {DatabaseSync} from "node:sqlite";
import {buildPositionAnalysis,parsePositionSymbol,type PositionEvidence} from "../shared/ai-position-evidence.ts";
/** A single exact-symbol aggregate. No names, identifiers, provider payloads,
 * credentials, transaction history or unrelated positions are returned. */
export function readPositionEvidence(db:DatabaseSync,symbol:string){
 if(parsePositionSymbol(symbol)!==symbol)throw Error("Invalid symbol");
 const row=db.prepare(
  "SELECT COUNT(DISTINCT a.id) AS assetCount, COUNT(*) AS holdingCount, "+
  "COUNT(CASE WHEN typeof(h.quantity) IN ('integer','real') THEN 1 END) AS quantityCount, "+
  "SUM(CASE WHEN typeof(h.quantity) IN ('integer','real') THEN h.quantity END) AS quantity, "+
  "COUNT(CASE WHEN typeof(h.market_value_czk) IN ('integer','real') THEN 1 END) AS valueCount, "+
  "SUM(CASE WHEN typeof(h.market_value_czk) IN ('integer','real') THEN h.market_value_czk END) AS valueCzk, "+
  "COUNT(CASE WHEN typeof(h.unrealized_pnl_czk) IN ('integer','real') THEN 1 END) AS pnlCount, "+
  "SUM(CASE WHEN typeof(h.unrealized_pnl_czk) IN ('integer','real') THEN h.unrealized_pnl_czk END) AS pnlCzk "+
  "FROM holdings h JOIN assets a ON a.id=h.asset_id JOIN accounts ac ON ac.id=h.account_id "+
  "WHERE a.symbol COLLATE NOCASE = ? AND ac.type IN ('brokerage','crypto','p2p')"
 ).get(symbol) as unknown as PositionEvidence;
 return buildPositionAnalysis(symbol,row);
}
