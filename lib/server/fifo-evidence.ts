import type {DatabaseSync} from "node:sqlite";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
import {explicitFillType} from "../shared/gross-sale-evidence.ts";
import {buildFifoEvidence,type LotEvent} from "../shared/fifo-evidence.ts";
export function readFifoEvidence(db:DatabaseSync,year:number,asOf:string,full=false){
 db.function("financeos_recorded_report_day",{deterministic:true},recordedReportDay);
 const rows=db.prepare(`
   SELECT t.id,t.account_id,ac.name AS account_name,a.id AS asset_id,a.symbol,t.kind,t.occurred_at,t.quantity,t.amount_czk,t.provider,t.raw_json
   FROM transactions t JOIN accounts ac ON ac.id=t.account_id
   LEFT JOIN assets a ON a.id=t.asset_id
   WHERE ac.type='brokerage' AND (a.asset_class IN ('stock','etf') OR a.id IS NULL)
     AND COALESCE(financeos_recorded_report_day(t.occurred_at)<=?,1)
     AND (t.kind IN ('buy','sell') OR
       (a.id IS NOT NULL AND t.kind NOT IN ('dividend','interest','fee','income','gift')) OR
       (a.id IS NULL AND (t.kind='adjustment' OR (t.kind IN ('transfer','deposit','withdrawal') AND t.quantity IS NOT NULL AND t.quantity<>0))))
 `).all(asOf);
 const numeric=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)?n:null;
 const events=rows.map((r):LotEvent=>({id:String(r.id),accountId:String(r.account_id),accountName:String(r.account_name),assetId:r.asset_id===null?null:String(r.asset_id),symbol:r.symbol===null?null:String(r.symbol),kind:String(r.kind),occurredAt:String(r.occurred_at),quantity:numeric(r.quantity),amountCzk:numeric(r.amount_czk)}));
 for(let i=0;i<rows.length;i++){const r=rows[i];if(r.provider!=="trading212"||!["buy","sell"].includes(String(r.kind)))continue;const type=explicitFillType(r.raw_json);if(type!==null&&type!=="TRADE")events.push({...events[i],kind:"adjustment"});}
 return buildFifoEvidence(events,year,asOf,"securities",full);
}
