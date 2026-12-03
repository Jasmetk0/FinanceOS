import type {DatabaseSync} from "node:sqlite";
import {HISTORICAL_EVENT_DAY_SQL,HISTORICAL_METADATA_STATE_SQL,VALID_HISTORY_QUANTITY_SQL} from "./historical-ledger-evidence.ts";
import {validCalendarDate} from "../shared/time-machine.ts";
function quantityDelta(kind: string, quantity: number): number {
  if (!Number.isFinite(quantity) || quantity === 0) return 0;

  if (kind === "buy") return Math.abs(quantity);
  if (kind === "sell") return -Math.abs(quantity);

  // Kraken non-trade ledger rows persist signed asset-unit quantities.
  if (
    [
      "deposit",
      "withdrawal",
      "interest",
      "transfer",
      "adjustment",
    ].includes(kind)
  ) {
    return quantity;
  }

  return 0;
}


/** Only assets with at least one usable CZK close are reconstructed.
 * Separate SQL cursors preserve per-asset transaction and price order
 * without retaining intermediate arrays alongside the final maps. */
export function readPricedHistoryInputs(db:DatabaseSync){
 const eventsByAsset=new Map<string,Array<{date:string;delta:number}>>();
 const priceByAssetDate=new Map<string,Map<string,number>>();
 const excludedAssetIds=new Set<string>();
 // The existing reconstruction is a partial, all-history estimate. As
 // with reviewed Trading 212 orders, quarantine an affected instrument
 // for the entire series rather than present a silently incomplete balance.
 const events=db.prepare(`
   WITH relevant AS (
     SELECT t.asset_id,t.kind,t.occurred_at,t.quantity,t.category,t.rowid AS event_rowid,
       ${HISTORICAL_EVENT_DAY_SQL} AS event_day,
       ${HISTORICAL_METADATA_STATE_SQL} AS metadata_state
     FROM transactions t
     WHERE t.asset_id IN (
       SELECT a.id FROM assets a JOIN asset_prices p ON p.asset_id=a.id WHERE p.close_czk IS NOT NULL
     ) AND (t.category='trading212_order_review' OR
       t.kind IN ('buy','sell','deposit','withdrawal','interest','transfer','adjustment'))
   ), classified AS (
     SELECT *,CASE WHEN category='trading212_order_review' THEN 'uncertain'
       WHEN metadata_state=1 THEN 'excluded'
       WHEN event_day IS NULL OR metadata_state=2 THEN 'uncertain'
       WHEN kind IN ('buy','sell') AND (quantity IS NULL OR NOT (${VALID_HISTORY_QUANTITY_SQL})) THEN 'uncertain'
       WHEN quantity IS NULL OR quantity=0 THEN 'ignored'
       WHEN NOT (${VALID_HISTORY_QUANTITY_SQL}) THEN 'uncertain'
       ELSE 'usable' END AS evidence_kind
     FROM relevant
   )
   , excluded AS (SELECT DISTINCT asset_id FROM classified WHERE evidence_kind='uncertain')
   SELECT asset_id,kind,event_day,CAST(quantity AS REAL) AS quantity,occurred_at,event_rowid,0 AS excluded
   FROM classified WHERE evidence_kind='usable' AND asset_id NOT IN (SELECT asset_id FROM excluded)
   UNION ALL
   SELECT asset_id,NULL,NULL,NULL,NULL,NULL,1 FROM excluded
   ORDER BY asset_id,occurred_at ASC,event_rowid ASC
 `).iterate();
 for(const row of events){
   if(row.excluded===1){excludedAssetIds.add(String(row.asset_id));continue;}
   const delta=quantityDelta(String(row.kind),Number(row.quantity));
   if(delta===0)continue;
   const assetId=String(row.asset_id);
   let list=eventsByAsset.get(assetId);
   if(!list){list=[];eventsByAsset.set(assetId,list);}
   list.push({date:String(row.event_day),delta});
 }
 const prices=db.prepare(`
   SELECT p.asset_id,p.price_date,p.close_czk FROM asset_prices p
   JOIN assets a ON a.id=p.asset_id
   WHERE p.close_czk IS NOT NULL
   ORDER BY p.asset_id,p.price_date ASC
 `).iterate();
 for(const row of prices){
   const price=typeof row.close_czk==="number"?row.close_czk:null;
   const date=String(row.price_date);
   if(price===null||!Number.isFinite(price)||price<=0||!validCalendarDate(date))continue;
   const assetId=String(row.asset_id);
   let map=priceByAssetDate.get(assetId);
   if(!map){map=new Map();priceByAssetDate.set(assetId,map);}
   map.set(date,price);
 }
 return {eventsByAsset,priceByAssetDate,excludedAssetIds};
}
