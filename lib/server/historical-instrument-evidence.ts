import type {DatabaseSync} from "node:sqlite";
import {validCalendarDate} from "../shared/time-machine.ts";

export type HistoricalInstrumentRow={
 assetId:string;symbol:string;name:string;assetClass:string;
 buyCount:number;sellCount:number;missingQuantityCount:number;otherQuantityEvents:number;
 netTradeQuantity:number|null;exactCloseCzk:number|null;estimatedValueCzk:number|null;
};
/** Deliberately narrower than holdings reconstruction: net recorded trades only.
 * Never use today's holdings, later trades, or earlier/later price rows.
 * The cutoff is the stored transaction calendar-date prefix, like priced history.
 * Explicit enrichment-only rows never contribute units. Quarantined orders,
 * uncertain metadata and undated relevant events suppress estimated value.
 * Invalid date prefixes cannot establish whether an event preceded the cutoff.
 * Absence of flagged events does not establish a complete opening balance. */
export function readHistoricalInstrumentEvidence(db:DatabaseSync,date:string){
 if(!validCalendarDate(date))throw new RangeError("Invalid historical evidence date");
 const rows=db.prepare(`
   WITH relevant AS (
     SELECT t.asset_id,t.kind,t.quantity,t.category,
       CASE WHEN length(t.occurred_at)>=10
         AND substr(t.occurred_at,1,10)=date(substr(t.occurred_at,1,10),'+0 days')
         AND (length(t.occurred_at)=10 OR substr(t.occurred_at,11,1) IN ('T',' '))
         THEN substr(t.occurred_at,1,10) ELSE NULL END AS event_day,
       CASE WHEN t.raw_json IS NULL OR trim(t.raw_json)='' THEN 0
         WHEN json_valid(t.raw_json) THEN CASE
           WHEN json_type(t.raw_json,'$.enrichmentOnly')='true' THEN 1
           WHEN json_type(t.raw_json,'$.enrichmentOnly') IS NULL OR json_type(t.raw_json,'$.enrichmentOnly')='false' THEN 0
           ELSE 2 END
         ELSE 2 END AS metadata_state
     FROM transactions t JOIN assets a ON a.id=t.asset_id
     WHERE a.asset_class IN ('stock','etf','crypto') AND
       (t.kind IN ('buy','sell','deposit','withdrawal','transfer','adjustment')
        OR t.category='trading212_order_review' OR (t.quantity IS NOT NULL AND t.quantity<>0))
   ), classified AS (
     SELECT asset_id,kind,quantity,
       CASE WHEN category='trading212_order_review' THEN 'uncertain'
         WHEN metadata_state=1 THEN 'excluded'
         WHEN event_day IS NULL OR metadata_state=2 THEN 'uncertain'
         WHEN kind IN ('buy','sell') THEN 'trade'
         ELSE 'other' END AS evidence_kind
     FROM relevant WHERE event_day IS NULL OR event_day<=?
   ), evidence AS (
     SELECT asset_id,
       SUM(CASE WHEN evidence_kind='trade' AND kind='buy' THEN 1 ELSE 0 END) AS buys,
       SUM(CASE WHEN evidence_kind='trade' AND kind='sell' THEN 1 ELSE 0 END) AS sells,
       SUM(CASE WHEN evidence_kind='trade' AND
         (quantity IS NULL OR typeof(quantity) NOT IN ('real','integer') OR quantity=0 OR ABS(quantity)>1.7976931348623157e308)
         THEN 1 ELSE 0 END) AS missing,
       SUM(CASE WHEN evidence_kind IN ('uncertain','other') THEN 1 ELSE 0 END) AS other_events,
       SUM(CASE WHEN evidence_kind='trade' AND kind='buy' THEN ABS(quantity)
         WHEN evidence_kind='trade' AND kind='sell' THEN -ABS(quantity) ELSE 0 END) AS net_quantity
     FROM classified WHERE evidence_kind<>'excluded'
     GROUP BY asset_id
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
