import type {DatabaseSync} from "node:sqlite";
import {summarizeGrossSales,grossSaleFillId,type GrossSaleInput} from "../shared/gross-sale-evidence.ts";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
export function readGrossSales(db:DatabaseSync,year:number,asOf:string,full=false){
 db.function("financeos_recorded_report_day",{deterministic:true},recordedReportDay);
 db.function("financeos_gross_sale_fill_id",{deterministic:true},grossSaleFillId);
 const rows=db.prepare(`
   WITH relevant AS MATERIALIZED (
   SELECT t.id,t.account_id,t.provider,a.id AS asset_id,a.symbol,financeos_recorded_report_day(t.occurred_at) AS report_day,t.quantity,t.raw_json,
     CASE WHEN t.provider='trading212' THEN financeos_gross_sale_fill_id(t.raw_json) ELSE NULL END AS fill_id
   FROM transactions t JOIN accounts ac ON ac.id=t.account_id
   LEFT JOIN assets a ON a.id=t.asset_id
   WHERE ac.type='brokerage' AND t.kind='sell'
     AND (a.asset_class IN ('stock','etf') OR a.id IS NULL)
   ),
   duplicates AS MATERIALIZED (
     SELECT account_id,provider,fill_id FROM relevant WHERE fill_id IS NOT NULL
     GROUP BY account_id,provider,fill_id HAVING COUNT(*)>1
   )
   SELECT 0 AS undated,r.id,r.account_id,r.provider,r.asset_id,r.symbol,r.report_day,r.quantity,r.raw_json,0 AS excluded_count,
     CASE WHEN d.fill_id IS NULL THEN 0 ELSE 1 END AS duplicate_fill
   FROM relevant r LEFT JOIN duplicates d ON d.account_id=r.account_id AND d.provider=r.provider AND d.fill_id=r.fill_id
   WHERE r.report_day BETWEEN ? AND ?
   UNION ALL
   SELECT 1,NULL,NULL,provider,NULL,NULL,NULL,NULL,NULL,COUNT(*),0
   FROM relevant WHERE report_day IS NULL GROUP BY provider
 `).all(String(year)+"-01-01",asOf);
 const unassignedDatesByProvider=rows.filter(r=>r.undated===1).map(r=>({provider:String(r.provider),count:Number(r.excluded_count)})).sort((a,b)=>a.provider.localeCompare(b.provider));
 const unassignedDateCount=unassignedDatesByProvider.reduce((sum,row)=>sum+row.count,0);
 return {year,asOf,unassignedDateCount,unassignedDatesByProvider,...summarizeGrossSales(rows.filter(r=>r.undated===0).map((r):GrossSaleInput=>({
   id:String(r.id),accountId:String(r.account_id),provider:String(r.provider),assetId:r.asset_id===null?null:String(r.asset_id),
   symbol:r.symbol===null?null:String(r.symbol),date:String(r.report_day),quantity:typeof r.quantity==="number"&&Number.isFinite(r.quantity)?r.quantity:null,raw:r.raw_json,duplicateFill:r.duplicate_fill===1
 })),full)};
}
