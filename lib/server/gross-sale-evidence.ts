import type {DatabaseSync} from "node:sqlite";
import {summarizeGrossSales,type GrossSaleInput} from "../shared/gross-sale-evidence.ts";
export function readGrossSales(db:DatabaseSync,year:number,asOf:string,full=false){
 const rows=db.prepare(`
   SELECT t.id,t.account_id,t.provider,a.id AS asset_id,a.symbol,t.occurred_at,t.quantity,t.raw_json
   FROM transactions t JOIN accounts ac ON ac.id=t.account_id
   LEFT JOIN assets a ON a.id=t.asset_id
   WHERE ac.type='brokerage' AND t.kind='sell'
     AND (a.asset_class IN ('stock','etf') OR a.id IS NULL)
     AND substr(t.occurred_at,1,10) BETWEEN ? AND ?
 `).all(String(year)+"-01-01",asOf);
 return {year,asOf,...summarizeGrossSales(rows.map((r):GrossSaleInput=>({
   id:String(r.id),accountId:String(r.account_id),provider:String(r.provider),assetId:r.asset_id===null?null:String(r.asset_id),
   symbol:r.symbol===null?null:String(r.symbol),date:String(r.occurred_at).slice(0,10),quantity:typeof r.quantity==="number"&&Number.isFinite(r.quantity)?r.quantity:null,raw:r.raw_json
 })),full)};
}
