import type {DatabaseSync} from "node:sqlite";
export const HISTORICAL_SALE_LIMIT=100;
export function readHistoricalSaleScenarios(db:DatabaseSync,date:string){
 const rows=db.prepare(`
   SELECT t.id,t.occurred_at,t.quantity,t.amount_czk,a.id AS asset_id,a.symbol,a.name,p.close_czk
   FROM transactions t JOIN assets a ON a.id=t.asset_id
   LEFT JOIN asset_prices p ON p.asset_id=a.id AND p.price_date=?
   WHERE t.kind='sell' AND a.asset_class IN ('stock','etf','crypto')
     AND substr(t.occurred_at,1,10) < ?
   ORDER BY t.occurred_at DESC,t.id DESC LIMIT ?
 `).all(date,date,HISTORICAL_SALE_LIMIT+1);
 return {truncated:rows.length>HISTORICAL_SALE_LIMIT,rows:rows.slice(0,HISTORICAL_SALE_LIMIT).map(r=>{
   const positive=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>0?n:null;
   const quantity=typeof r.quantity==="number"?positive(Math.abs(r.quantity)):null;
   const proceeds=positive(r.amount_czk);
   const close=positive(r.close_czk);
   const product=quantity!==null&&close!==null?quantity*close:null;
   const value=product!==null&&Number.isFinite(product)?product:null;
   const delta=value!==null&&proceeds!==null?value-proceeds:null;
   return {id:String(r.id),assetId:String(r.asset_id),symbol:String(r.symbol),name:String(r.name),saleDate:String(r.occurred_at).slice(0,10),quantity,recordedAmountCzk:proceeds,exactCloseCzk:close,hypotheticalValueCzk:value,differenceCzk:delta!==null&&Number.isFinite(delta)?delta:null};
 })};
}
