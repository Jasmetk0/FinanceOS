import type {DatabaseSync} from "node:sqlite";
function num(value:unknown){
 const parsed=Number(value);return Number.isFinite(parsed)?parsed:0;
}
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
 * Separate SQL streams preserve per-asset transaction and price order. */
export function readPricedHistoryInputs(db:DatabaseSync){
 const eventsByAsset=new Map<string,Array<{date:string;delta:number}>>();
 const priceByAssetDate=new Map<string,Map<string,number>>();
 const events=db.prepare(`
   SELECT asset_id,kind,occurred_at,quantity FROM transactions
   WHERE quantity IS NOT NULL AND asset_id NOT IN (
     SELECT asset_id FROM transactions WHERE category='trading212_order_review' AND asset_id IS NOT NULL
   ) AND asset_id IN (
     SELECT a.id FROM assets a JOIN asset_prices p ON p.asset_id=a.id WHERE p.close_czk IS NOT NULL
   )
   ORDER BY asset_id,occurred_at ASC,rowid ASC
 `).all();
 for(const row of events){
   const delta=quantityDelta(String(row.kind),num(row.quantity));
   if(delta===0)continue;
   const assetId=String(row.asset_id);
   let list=eventsByAsset.get(assetId);
   if(!list){list=[];eventsByAsset.set(assetId,list);}
   list.push({date:String(row.occurred_at).slice(0,10),delta});
 }
 const prices=db.prepare(`
   SELECT p.asset_id,p.price_date,p.close_czk FROM asset_prices p
   JOIN assets a ON a.id=p.asset_id
   WHERE p.close_czk IS NOT NULL
   ORDER BY p.asset_id,p.price_date ASC
 `).all();
 for(const row of prices){
   const assetId=String(row.asset_id);
   let map=priceByAssetDate.get(assetId);
   if(!map){map=new Map();priceByAssetDate.set(assetId,map);}
   map.set(String(row.price_date),num(row.close_czk));
 }
 return {eventsByAsset,priceByAssetDate};
}
