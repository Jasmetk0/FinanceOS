import type {DatabaseSync} from "node:sqlite";
import {buildPositionAnalysis,parsePositionSymbol,type PositionEvidence} from "../shared/ai-position-evidence.ts";
/** A single exact-symbol aggregate. No names, identifiers, provider payloads,
 * credentials, transaction history or unrelated positions are returned.
 * Phantom uses numeric zero for unpriced tokens. Such rows retain quantity
 * evidence, but must not be presented as a verified zero monetary value. */
export function readPositionEvidence(db:DatabaseSync,symbol:string){
 if(parsePositionSymbol(symbol)!==symbol)throw Error("Invalid symbol");
 const row=db.prepare(
  "WITH selected AS (SELECT a.id AS asset_id,h.quantity,h.market_value_czk,h.unrealized_pnl_czk, "+
  "CASE WHEN ac.provider != 'phantom' THEN 1 "+
  "WHEN typeof(h.current_price) IN ('integer','real') AND h.current_price>=0 AND h.current_price<=1e300 "+
  "AND CASE WHEN json_valid(h.raw_json) THEN "+
  "(json_extract(h.raw_json,'$.native')=1 OR json_extract(h.raw_json,'$.pricing')='current-usd') "+
  "AND json_extract(h.raw_json,'$.pricing') IS NOT 'unpriced' ELSE 0 END THEN 1 ELSE 0 END AS priced "+
  "FROM holdings h JOIN assets a ON a.id=h.asset_id JOIN accounts ac ON ac.id=h.account_id "+
  "WHERE a.symbol COLLATE NOCASE = ? AND ac.type IN ('brokerage','crypto','p2p')) "+
  "SELECT COUNT(DISTINCT asset_id) AS assetCount, COUNT(*) AS holdingCount, "+
  "COUNT(CASE WHEN typeof(quantity) IN ('integer','real') THEN 1 END) AS quantityCount, "+
  "SUM(CASE WHEN typeof(quantity) IN ('integer','real') THEN quantity END) AS quantity, "+
  "COUNT(CASE WHEN priced=1 AND typeof(market_value_czk) IN ('integer','real') THEN 1 END) AS valueCount, "+
  "SUM(CASE WHEN priced=1 AND typeof(market_value_czk) IN ('integer','real') THEN market_value_czk END) AS valueCzk, "+
  "COUNT(CASE WHEN priced=1 AND typeof(unrealized_pnl_czk) IN ('integer','real') THEN 1 END) AS pnlCount, "+
  "SUM(CASE WHEN priced=1 AND typeof(unrealized_pnl_czk) IN ('integer','real') THEN unrealized_pnl_czk END) AS pnlCzk "+
  "FROM selected"
 ).get(symbol) as unknown as PositionEvidence;
 return buildPositionAnalysis(symbol,row);
}
