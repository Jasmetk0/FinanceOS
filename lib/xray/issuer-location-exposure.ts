import type {XRayResult,XRayConstituent} from "./engine.ts";
import {normalizeIssuerLocation} from "./issuer-location.ts";
const eps=(v:number)=>Math.max(1e-6,Math.abs(v)*1e-10);
const pct=(v:number,total:number)=>total>0?100*v/total:0;
const key=(s:string|null)=>s?.trim().toUpperCase()??"";
const physical=(r:XRayConstituent)=>r.exposureBasis===undefined||r.exposureBasis==="fund-holdings";
/** Only literal Location labels on selected, accepted iShares physical
 * holdings. No cross-fund inference or direct-stock propagation. */
export function calculateIssuerLocations(report:XRayResult,rows:readonly XRayConstituent[]){
 const total=report.denominatorCzk;
 if(![total,report.directCzk,report.fundsCzk,report.mappedCzk,report.unallocatedCzk,report.estimatedProxyCzk].every(v=>Number.isFinite(v)&&v>=0)||
    Math.abs(total-report.directCzk-report.fundsCzk)>eps(total)||
    Math.abs(total-report.mappedCzk-report.unallocatedCzk)>eps(total))
    throw new RangeError("Nesouhlasí základ X-Ray.");
 const byFund=new Map<string,XRayConstituent[]>();
 for(const r of rows){const id=key(r.fundIsin);if(!id)continue;const list=byFund.get(id)??[];list.push(r);byFund.set(id,list);}
 const groups=new Map<string,number>();
 let known=0,fundTotal=0;
 const funds=report.funds.map(f=>{
   if(![f.valueCzk,f.mappedCzk,f.unmappedCzk].every(v=>Number.isFinite(v)&&v>=0)||Math.abs(f.valueCzk-f.mappedCzk-f.unmappedCzk)>eps(f.valueCzk))throw new RangeError("Nesouhlasí hodnota ETF.");
   fundTotal+=f.valueCzk;
   let classified=0;
   const accepted=(byFund.get(key(f.isin))??[]).filter(r=>r.asOf===f.asOf&&r.source===f.source);
   if(f.mappedCzk>0&&f.asOf&&f.source?.startsWith("iShares official holdings (")&&!f.exposureBasis&&accepted.length&&accepted.every(physical)){
     for(const r of accepted){
       if(r.kind!=="stock")continue;
       const location=normalizeIssuerLocation(r.issuerLocation);
       if(!location)continue;
       const part=f.valueCzk*r.weightPct/100;
       if(!Number.isFinite(part)||part<0)throw new RangeError("Neplatná váha lokality.");
       groups.set(location,(groups.get(location)??0)+part);classified+=part;
     }
   }
   if(classified>f.mappedCzk+eps(f.valueCzk))throw new RangeError("Lokality přesahují rozklad ETF.");
   known+=classified;
   return {isin:f.isin,symbol:f.symbol,valueCzk:f.valueCzk,classifiedCzk:classified,unknownCzk:Math.max(0,f.valueCzk-classified),coveragePct:pct(classified,f.valueCzk),asOf:f.asOf,source:f.source};
 });
 if(Math.abs(fundTotal-report.fundsCzk)>eps(total)||known>total+eps(total)||known+report.estimatedProxyCzk>report.fundsCzk+eps(total))throw new RangeError("Lokality nezachovávají hodnotu portfolia.");
 const locations=[...groups].filter(([,v])=>v>0).map(([location,valueCzk])=>({location,valueCzk,weightPct:pct(valueCzk,total)})).sort((a,b)=>b.valueCzk-a.valueCzk||a.location.localeCompare(b.location));
 return {totalCzk:total,knownCzk:known,unknownCzk:Math.max(0,total-known),coveragePct:pct(known,total),directUnknownCzk:report.directCzk,proxyUnknownCzk:report.estimatedProxyCzk,locations,funds};
}
