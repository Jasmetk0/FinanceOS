import type {DatabaseSync} from "node:sqlite";
import {incomeCalendarMonths,type UnassignedIncomeDate} from "./monthly-income-evidence.ts";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
export type DividendInstrumentEvidence={
 assetId:string|null;symbol:string|null;name:string|null;provider:string;
 knownCzk:number;knownCount:number;missingCount:number;latestDate:string;
};
/** Same date window, accounts and signed amount semantics as monthly income.
 * Retain unidentified rows as a separate group; never guess identity by ticker. */
export function readDividendInstrumentEvidence(db:DatabaseSync,asOf:string){
 const months=incomeCalendarMonths(asOf);
 const monthsStart=months[0]+"-01";
 db.function("financeos_recorded_report_day",{deterministic:true},recordedReportDay);
 const rows=db.prepare(`
   WITH relevant AS MATERIALIZED (
    SELECT a.id AS asset_id,a.symbol,a.name,t.provider,t.amount_czk,financeos_recorded_report_day(t.occurred_at) AS report_day
    FROM transactions t JOIN accounts ac ON ac.id=t.account_id
    LEFT JOIN assets a ON a.id=t.asset_id
    WHERE ac.type IN ('brokerage','crypto','p2p') AND t.kind='dividend'
   )
   SELECT 0 AS undated,asset_id,symbol,name,provider,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN amount_czk ELSE 0 END) AS known,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN 1 ELSE 0 END) AS known_count,
     SUM(CASE WHEN typeof(amount_czk) IN ('integer','real') AND ABS(amount_czk)<=1.7976931348623157e308 THEN 0 ELSE 1 END) AS missing_count,
     MAX(report_day) AS latest_date
   FROM relevant WHERE report_day BETWEEN ? AND ?
   GROUP BY asset_id,symbol,name,provider
   UNION ALL
   SELECT 1,NULL,NULL,NULL,provider,0,0,COUNT(*),NULL FROM relevant WHERE report_day IS NULL GROUP BY provider
   ORDER BY undated,asset_id,provider
 `).all(monthsStart,asOf);
 const unassignedDates:UnassignedIncomeDate[]=rows.filter(r=>r.undated===1).map(r=>({provider:String(r.provider),bucket:"dividend",count:Number(r.missing_count)}));
 return {asOf,unassignedDates,rows:rows.filter(r=>r.undated===0).map((r):DividendInstrumentEvidence=>({
   assetId:r.asset_id===null?null:String(r.asset_id),symbol:r.symbol===null?null:String(r.symbol),
   name:r.name===null?null:String(r.name),provider:String(r.provider),
   knownCzk:Number(r.known),knownCount:Number(r.known_count),missingCount:Number(r.missing_count),latestDate:String(r.latest_date)
 }))};
}
