import type {DatabaseSync} from "node:sqlite";
import {recordedReportDay} from "../shared/recorded-report-day.ts";
import {buildCryptoEvidence,type CryptoEvent} from "../shared/crypto-tax-evidence.ts";
export function readCryptoEvidence(db:DatabaseSync,year:number,asOf:string,full=false){
 db.function("financeos_recorded_report_day",{deterministic:true},recordedReportDay);
 const rows=db.prepare(`
 SELECT t.id,t.account_id,ac.name AS account_name,a.id AS asset_id,a.symbol,t.kind,t.occurred_at,t.quantity,t.amount_czk,t.amount,t.currency,t.category,t.flow_scope,t.provider,t.raw_json
 FROM transactions t JOIN accounts ac ON ac.id=t.account_id LEFT JOIN assets a ON a.id=t.asset_id
 WHERE (a.asset_class='crypto' OR (a.id IS NULL AND ac.type='crypto'))
 AND COALESCE(financeos_recorded_report_day(t.occurred_at)<=?,1)
 `).all(asOf);
 const n=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:null;
 const str=(v:unknown)=>typeof v==="string"?v:null;
 return buildCryptoEvidence(rows.map((r):CryptoEvent=>({
 id:String(r.id),accountId:String(r.account_id),accountName:String(r.account_name),assetId:str(r.asset_id),symbol:str(r.symbol),
 kind:String(r.kind),occurredAt:String(r.occurred_at),quantity:n(r.quantity),amountCzk:n(r.amount_czk),nativeAmount:n(r.amount),
 currency:String(r.currency),category:str(r.category),flowScope:str(r.flow_scope),provider:String(r.provider),raw:r.raw_json
 })),year,asOf,full);
}
