import type {DatabaseSync} from "node:sqlite";
import {summarizeDistributionEvidence,type DistributionInput} from "../shared/distribution-tax-evidence.ts";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
export function readDistributionTaxEvidence(db:DatabaseSync,year:number,asOf:string,full=false){
 // Invalid dates have no reliable year. Count them across the entire relevant ledger.
 db.function("financeos_recorded_report_day",{deterministic:true},recordedReportDay);
 const rows=db.prepare(`
 WITH relevant AS MATERIALIZED (
 SELECT t.id,t.account_id,t.provider,t.kind,financeos_recorded_report_day(t.occurred_at) AS report_day,t.amount_czk,t.raw_json,a.symbol
 FROM transactions t JOIN accounts ac ON ac.id=t.account_id LEFT JOIN assets a ON a.id=t.asset_id
 WHERE ac.type IN ('brokerage','crypto','p2p')
 AND (t.kind='dividend' OR (t.kind='fee' AND t.category='withholding_tax') OR
      (t.provider='trading212' AND t.category IN ('trading212_distribution_interest','trading212_distribution_review')))
 )
 SELECT 0 AS undated,id,account_id,provider,kind,report_day,amount_czk,raw_json,symbol,0 AS excluded_count
 FROM relevant WHERE report_day BETWEEN ? AND ?
 UNION ALL
 SELECT 1,NULL,NULL,provider,CASE WHEN kind='fee' THEN 'fee' ELSE 'distribution' END,NULL,NULL,NULL,NULL,COUNT(*)
 FROM relevant WHERE report_day IS NULL GROUP BY provider,CASE WHEN kind='fee' THEN 'fee' ELSE 'distribution' END
 `).all(String(year)+"-01-01",asOf);
 const unassignedDatesByProvider=rows.filter(r=>r.undated===1).map(r=>({provider:String(r.provider),kind:r.kind==="fee"?"withholding" as const:"distribution" as const,count:Number(r.excluded_count)})).sort((a,b)=>a.provider.localeCompare(b.provider)||a.kind.localeCompare(b.kind));
 const unassignedDateCount=unassignedDatesByProvider.reduce((sum,row)=>sum+row.count,0);
 return {year,asOf,unassignedDateCount,unassignedDatesByProvider,...summarizeDistributionEvidence(rows.filter(r=>r.undated===0).map((r):DistributionInput=>({
 id:String(r.id),accountId:String(r.account_id),provider:String(r.provider),symbol:r.symbol===null?null:String(r.symbol),
 date:String(r.report_day),kind:r.kind==="fee"?"withholding":"dividend",
 amountCzk:typeof r.amount_czk==="number"&&Number.isFinite(r.amount_czk)?r.amount_czk:null,raw:r.raw_json
 })),full)};
}
