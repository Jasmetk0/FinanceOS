import type {DatabaseSync} from "node:sqlite";
import {summarizeGrossSales,type GrossSaleInput} from "../shared/gross-sale-evidence.ts";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
export function readGrossSales(db:DatabaseSync,year:number,asOf:string,full=false){
 db.function("financeos_recorded_report_day",{deterministic:true},recordedReportDay);
 const rows=db.prepare(`
   WITH relevant AS MATERIALIZED (
   SELECT t.id,t.account_id,t.provider,a.id AS asset_id,a.symbol,financeos_recorded_report_day(t.occurred_at) AS report_day,t.quantity,t.raw_json
   FROM transactions t JOIN accounts ac ON ac.id=t.account_id
   LEFT JOIN assets a ON a.id=t.asset_id
   WHERE ac.type='brokerage' AND t.kind='sell'
     AND (a.asset_class IN ('stock','etf') OR a.id IS NULL)
   )
   SELECT 0 AS undated,id,account_id,provider,asset_id,symbol,report_day,quantity,raw_json,0 AS excluded_count
   FROM relevant WHERE report_day BETWEEN ? AND ?
   UNION ALL
   SELECT 1,NULL,NULL,provider,NULL,NULL,NULL,NULL,NULL,COUNT(*)
   FROM relevant WHERE report_day IS NULL GROUP BY provider
 `).all(String(year)+"-01-01",asOf);
 const unassignedDatesByProvider=rows.filter(r=>r.undated===1).map(r=>({provider:String(r.provider),count:Number(r.excluded_count)})).sort((a,b)=>a.provider.localeCompare(b.provider));
 const unassignedDateCount=unassignedDatesByProvider.reduce((sum,row)=>sum+row.count,0);
 return {year,asOf,unassignedDateCount,unassignedDatesByProvider,...summarizeGrossSales(rows.filter(r=>r.undated===0).map((r):GrossSaleInput=>({
   id:String(r.id),accountId:String(r.account_id),provider:String(r.provider),assetId:r.asset_id===null?null:String(r.asset_id),
   symbol:r.symbol===null?null:String(r.symbol),date:String(r.report_day),quantity:typeof r.quantity==="number"&&Number.isFinite(r.quantity)?r.quantity:null,raw:r.raw_json
 })),full)};
}
