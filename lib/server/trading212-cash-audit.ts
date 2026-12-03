import type {DatabaseSync} from "node:sqlite";
import {inspectTradeCash,summarizeTradeCash,type CashAuditInput} from "../shared/trading212-cash-audit.ts";
function* readRows(db:DatabaseSync,accountId:string|null,from:string,through:string):IterableIterator<CashAuditInput>{
 const rows=db.prepare(`SELECT t.id,t.occurred_at,t.kind,t.category,t.amount,t.currency,t.amount_czk,t.raw_json,a.symbol
 FROM transactions t LEFT JOIN assets a ON a.id=t.asset_id
 WHERE t.provider='trading212' AND t.external_id LIKE 'order:%'
 AND (t.kind IN ('buy','sell') OR t.category='trading212_order_review')
 AND substr(t.occurred_at,1,10) BETWEEN ? AND ? AND (? IS NULL OR t.account_id=?)`).iterate(from,through,accountId,accountId);
 const n=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:null;
 for(const r of rows)yield {id:String(r.id),date:String(r.occurred_at).slice(0,10),kind:String(r.kind),category:r.category===null?null:String(r.category),symbol:r.symbol===null?null:String(r.symbol),amount:n(r.amount),currency:String(r.currency),amountCzk:n(r.amount_czk),raw:r.raw_json};
}
export function readTrading212CashAudit(db:DatabaseSync,year:number,asOf:string){
 return {year,asOf,...summarizeTradeCash(readRows(db,null,String(year)+"-01-01",asOf))};
}
export function countUnresolvedTradeCash(db:DatabaseSync,accountId:string,asOf:string){
 let count=0;
 for(const row of readRows(db,accountId,"0000-01-01",asOf)){
   const d=inspectTradeCash(row);
   if(d.status!=="wallet_match"||d.missingCzk)count++;
 }
 return count;
}
