import {createHash} from "node:crypto";
import type {DatabaseSync} from "node:sqlite";

type Price={priceDate:string;close:number;currency:string};

export class StalePriceImportReview extends Error{
 constructor(){super("Historické ceny nebo instrument se změnily. Proveď nový kontrolní náhled.");}
}

/** Compare only the selected instrument and incoming days, in one bounded
 * price query. Keep source/FX/import timestamp in the optimistic snapshot. */
export function compareHistoricalPriceImport(db:DatabaseSync,assetId:string,source:string,rows:readonly Price[]){
 const asset=db.prepare("SELECT id, provider, external_id, symbol, currency FROM assets WHERE id=?").get(assetId);
 if(!asset)throw new Error("Selected asset does not exist.");
 const sorted=[...rows].sort((a,b)=>a.priceDate.localeCompare(b.priceDate));
 const existing=db.prepare("SELECT price_date, close, currency, close_czk, source, imported_at FROM asset_prices WHERE asset_id=? AND price_date IN (SELECT value FROM json_each(?)) ORDER BY price_date").all(assetId,JSON.stringify(sorted.map(row=>row.priceDate)));
 const byDay=new Map(existing.map(row=>[String(row.price_date),row]));
 const newRows:Price[]=[],changedRows:Price[]=[],repairRows:Price[]=[];
 const examples:{date:string;oldClose:number|null;oldCurrency:string;oldSource:string;newClose:number;newCurrency:string}[]=[];
 let unchanged=0;
 for(const row of sorted){
  const old=byDay.get(row.priceDate);
  if(!old){newRows.push(row);continue;}
  if(old.close===row.close&&old.currency===row.currency){
   unchanged++;
   if(old.close_czk===null)repairRows.push(row);
   continue;
  }
  changedRows.push(row);
  if(examples.length<10)examples.push({date:row.priceDate,oldClose:typeof old.close==="number"&&Number.isFinite(old.close)?old.close:null,oldCurrency:String(old.currency),oldSource:String(old.source??""),newClose:row.close,newCurrency:row.currency});
 }
 // Fingerprint is a stale-review check, not an authorization credential.
 const fingerprint=createHash("sha256").update(JSON.stringify([asset,source,sorted,existing])).digest("hex");
 return {fingerprint,newRows,changedRows,repairRows,summary:{fingerprint,newCount:newRows.length,changedCount:changedRows.length,unchanged,repairableFx:repairRows.length,examples}};
}

export function requireMatchingPriceReview(expected:unknown,actual:string){
 if(typeof expected!=="string"||expected!==actual)throw new StalePriceImportReview();
}

/** Only fill a genuinely absent conversion; preserve raw price and provenance.
 * Caller holds the transaction write lock. */
export function fillMissingHistoricalPriceFx(db:DatabaseSync,assetId:string,rows:readonly (Price&{closeCzk:number})[]){
 const statement=db.prepare("UPDATE asset_prices SET close_czk=? WHERE asset_id=? AND price_date=? AND close=? AND currency=? AND close_czk IS NULL");
 let repaired=0;
 for(const row of rows){
  if(!Number.isFinite(row.closeCzk)||row.closeCzk<=0)throw new Error("Invalid historical FX repair.");
  if(Number(statement.run(row.closeCzk,assetId,row.priceDate,row.close,row.currency).changes)!==1)throw new StalePriceImportReview();
  repaired++;
 }
 return repaired;
}
