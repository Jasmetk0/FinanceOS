import type {PositionPriceChartData} from "./position-price-history";
import {getDb} from "./db";
import {getCzkRates} from "./fx";
import {normalizeQuoteCurrency} from "../shared/position-price-chart.mjs";
import {currencyBucket,UNKNOWN_CURRENCY} from "../shared/currency-evidence";
import {fxWindows,decomposeFxReturn} from "../shared/position-fx-return";
export async function buildPositionFxReturn(chart:PositionPriceChartData){
 const currency=currencyBucket(chart.currency);
 const minor=normalizeQuoteCurrency(chart.currency)==="GBX";
 const base={currency:chart.currency,fxCurrency:currency,asOf:chart.asOfDate};
 if(currency===UNKNOWN_CURRENCY)return {...base,rows:[],reason:"Pro tuto měnu není dostupná bezpečná klasifikace."};
 if(currency!=="CZK"&&process.env.FINANCEOS_EXTERNAL_PRICE_FETCH==="off")return {...base,rows:[],reason:"Externí měnové dotazy jsou vypnuté."};
 try{
   // Use the exact same instrument and quote as its chart; retain source
   // provenance. Never combine CSV-converted and CNB-converted endpoints.
   const prices=getDb().prepare("SELECT price_date,close,currency,source FROM asset_prices WHERE asset_id=? ORDER BY price_date").all(chart.assetId)
     .filter(r=>normalizeQuoteCurrency(r.currency)===normalizeQuoteCurrency(chart.currency))
     .map(r=>({date:String(r.price_date),close:Number(r.close),source:String(r.source??"")}));
   const windows=fxWindows(prices,chart.asOfDate);
   const cache=new Map<string,Promise<number>>();
   function rate(date:string){
     let p=cache.get(date);
     if(!p){
       p=currency==="CZK"?Promise.resolve(1):getCzkRates(date).then(r=>{
         const v=r[currency];
         if(!Number.isFinite(v)||v<=0)throw new Error("Chybí kurz "+currency+" k "+date+".");
         return minor?v/100:v;
       });
       cache.set(date,p);
     }
     return p;
   }
   const rows=await Promise.all(windows.map(async w=>{
     if(!w.start||!w.end)return {...w,metrics:null};
     try{
       const [a,b]=await Promise.all([rate(w.start.date),rate(w.end.date)]);
       return {...w,metrics:decomposeFxReturn({...w.start,rate:a},{...w.end,rate:b})};
     }catch(e){return {...w,metrics:null,reason:e instanceof Error?e.message:"Chybí měnové údaje."};}
   }));
   return {...base,rows,reason:null};
 }catch(e){return {...base,rows:[],reason:e instanceof Error?e.message:"Měnový rozklad není dostupný."};}
}
