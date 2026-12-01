import type {DatabaseSync} from "node:sqlite";
import {incomeCalendarMonths} from "./monthly-income-evidence.ts";
export type DividendInstrumentEvidence={
 assetId:string|null;symbol:string|null;name:string|null;provider:string;
 knownCzk:number;knownCount:number;missingCount:number;latestDate:string;
};
/** Same date window, accounts and signed amount semantics as monthly income.
 * Retain unidentified rows as a separate group; never guess identity by ticker. */
export function readDividendInstrumentEvidence(db:DatabaseSync,asOf:string){
 const months=incomeCalendarMonths(asOf);
 const rows=db.prepare(`
   SELECT a.id AS asset_id,a.symbol,a.name,t.provider,
     SUM(CASE WHEN typeof(t.amount_czk) IN ('integer','real') AND ABS(t.amount_czk)<=1.7976931348623157e308 THEN t.amount_czk ELSE 0 END) AS known,
     SUM(CASE WHEN typeof(t.amount_czk) IN ('integer','real') AND ABS(t.amount_czk)<=1.7976931348623157e308 THEN 1 ELSE 0 END) AS known_count,
     SUM(CASE WHEN typeof(t.amount_czk) IN ('integer','real') AND ABS(t.amount_czk)<=1.7976931348623157e308 THEN 0 ELSE 1 END) AS missing_count,
     MAX(substr(t.occurred_at,1,10)) AS latest_date
   FROM transactions t JOIN accounts ac ON ac.id=t.account_id
   LEFT JOIN assets a ON a.id=t.asset_id
   WHERE ac.type IN ('brokerage','crypto','p2p') AND t.kind='dividend'
     AND substr(t.occurred_at,1,10) BETWEEN ? AND ?
   GROUP BY a.id,a.symbol,a.name,t.provider ORDER BY a.id,t.provider
 `).all(months[0]+"-01",asOf);
 return {asOf,rows:rows.map((r):DividendInstrumentEvidence=>({
   assetId:r.asset_id===null?null:String(r.asset_id),symbol:r.symbol===null?null:String(r.symbol),
   name:r.name===null?null:String(r.name),provider:String(r.provider),
   knownCzk:Number(r.known),knownCount:Number(r.known_count),missingCount:Number(r.missing_count),latestDate:String(r.latest_date)
 }))};
}
