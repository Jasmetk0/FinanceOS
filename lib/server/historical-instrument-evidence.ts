import type {DatabaseSync} from "node:sqlite";

export type HistoricalInstrumentRow={
 assetId:string;symbol:string;name:string;assetClass:string;
 buyCount:number;sellCount:number;missingQuantityCount:number;otherQuantityEvents:number;
 netTradeQuantity:number|null;exactCloseCzk:number|null;estimatedValueCzk:number|null;
};
/** Deliberately narrower than holdings reconstruction: net recorded trades only.
 * Never use today's holdings, later trades, or earlier/later price rows.
 * The cutoff is the stored transaction calendar-date prefix, like priced history.
 * Absence of flagged events does not establish a complete opening balance. */
export function readHistoricalInstrumentEvidence(db:DatabaseSync,date:string){
 const rows=db.prepare(`
   WITH evidence AS (
     SELECT t.asset_id,
       SUM(CASE WHEN t.kind='buy' THEN 1 ELSE 0 END) AS buys,
       SUM(CASE WHEN t.kind='sell' THEN 1 ELSE 0 END) AS sells,
       SUM(CASE WHEN t.kind IN ('buy','sell') AND
         (t.quantity IS NULL OR typeof(t.quantity) NOT IN ('real','integer') OR t.quantity=0 OR ABS(t.quantity)>1.7976931348623157e308)
         THEN 1 ELSE 0 END) AS missing,
       SUM(CASE WHEN t.kind NOT IN ('buy','sell') AND
         (t.kind IN ('deposit','withdrawal','transfer','adjustment') OR (t.quantity IS NOT NULL AND t.quantity<>0))
         THEN 1 ELSE 0 END) AS other_events,
       SUM(CASE WHEN t.kind='buy' THEN ABS(t.quantity)
         WHEN t.kind='sell' THEN -ABS(t.quantity) ELSE 0 END) AS net_quantity
     FROM transactions t JOIN assets a ON a.id=t.asset_id
     WHERE a.asset_class IN ('stock','etf','crypto') AND substr(t.occurred_at,1,10) <= ?
     GROUP BY t.asset_id
   )
   SELECT a.id,a.symbol,a.name,a.asset_class,e.buys,e.sells,e.missing,e.other_events,e.net_quantity,p.close_czk
   FROM evidence e JOIN assets a ON a.id=e.asset_id
   LEFT JOIN asset_prices p ON p.asset_id=a.id AND p.price_date=?
   WHERE e.buys+e.sells+e.other_events>0
   ORDER BY a.symbol,a.id
 `).all(date,date);
 return rows.map((r):HistoricalInstrumentRow=>{
   const missing=Number(r.missing),other=Number(r.other_events),buys=Number(r.buys),sells=Number(r.sells);
   const net=typeof r.net_quantity==="number"&&Number.isFinite(r.net_quantity)&&missing===0&&buys+sells>0?r.net_quantity:null;
   const close=typeof r.close_czk==="number"&&Number.isFinite(r.close_czk)&&r.close_czk>0?r.close_czk:null;
   const value=net!==null&&net>0&&other===0&&close!==null?net*close:null;
   return {assetId:String(r.id),symbol:String(r.symbol),name:String(r.name),assetClass:String(r.asset_class),
     buyCount:buys,sellCount:sells,missingQuantityCount:missing,otherQuantityEvents:other,netTradeQuantity:net,exactCloseCzk:close,
     estimatedValueCzk:value!==null&&Number.isFinite(value)?value:null};
 });
}
