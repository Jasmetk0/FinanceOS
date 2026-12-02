import type {DatabaseSync} from "node:sqlite";
import {summarizeDistributionEvidence,type DistributionInput} from "../shared/distribution-tax-evidence.ts";
export function readDistributionTaxEvidence(db:DatabaseSync,year:number,asOf:string,full=false){
 const rows=db.prepare(`
 SELECT t.id,t.account_id,t.provider,t.kind,t.occurred_at,t.amount_czk,t.raw_json,a.symbol
 FROM transactions t JOIN accounts ac ON ac.id=t.account_id LEFT JOIN assets a ON a.id=t.asset_id
 WHERE ac.type IN ('brokerage','crypto','p2p')
 AND (t.kind='dividend' OR (t.kind='fee' AND t.category='withholding_tax') OR
      (t.provider='trading212' AND t.category IN ('trading212_distribution_interest','trading212_distribution_review')))
 AND substr(t.occurred_at,1,10) BETWEEN ? AND ?
 `).all(String(year)+"-01-01",asOf);
 return {year,asOf,...summarizeDistributionEvidence(rows.map((r):DistributionInput=>({
 id:String(r.id),accountId:String(r.account_id),provider:String(r.provider),symbol:r.symbol===null?null:String(r.symbol),
 date:String(r.occurred_at).slice(0,10),kind:r.kind==="fee"?"withholding":"dividend",
 amountCzk:typeof r.amount_czk==="number"&&Number.isFinite(r.amount_czk)?r.amount_czk:null,raw:r.raw_json
 })),full)};
}
