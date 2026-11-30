import type {XRayResult,XRayConstituent} from "./engine.ts";
import {normalizeIssuerLocation} from "./issuer-location.ts";
const eps=(v:number)=>Math.max(1e-6,Math.abs(v)*1e-10);
const pct=(v:number,total:number)=>total>0?100*v/total:0;
const key=(s:string|null)=>s?.trim().toUpperCase()??"";
const physical=(r:XRayConstituent)=>r.exposureBasis===undefined||r.exposureBasis==="fund-holdings";
const exact=(s:string|null)=>/^[A-Z]{2}[A-Z0-9]{10}$/.test(key(s))?key(s):null;
const ishares=(s:string|null)=>s?.startsWith("iShares official holdings (")===true;
const otherOfficial=(s:string|null)=>s?.startsWith("Vanguard EU official GPX holdings; ")===true||s?.startsWith("State Street official daily SPYI XLSX; ")===true;
type Evidence={location:string;dates:Set<string>}|null;
type Group={issuerCzk:number;linkedFundCzk:number;directCzk:number};
/** Literal iShares Location, plus explicit same-share-class ISIN evidence.
 * Cross-fund transfer requires identical holdings dates; conflicting or
 * missing labels on an attesting ISIN prohibit transfer. Direct positions
 * are labeled by historical issuer evidence, not by their own broker. */
export function calculateIssuerLocations(report:XRayResult,rows:readonly XRayConstituent[]){
 const total=report.denominatorCzk;
 if(![total,report.directCzk,report.fundsCzk,report.mappedCzk,report.unallocatedCzk,report.estimatedProxyCzk].every(v=>Number.isFinite(v)&&v>=0)||
    Math.abs(total-report.directCzk-report.fundsCzk)>eps(total)||
    Math.abs(total-report.mappedCzk-report.unallocatedCzk)>eps(total))
    throw new RangeError("Nesouhlasí základ X-Ray.");
 const byFund=new Map<string,XRayConstituent[]>();
 for(const r of rows){const id=key(r.fundIsin);if(!id)continue;const list=byFund.get(id)??[];list.push(r);byFund.set(id,list);}
 const acceptedFunds=report.funds.map(f=>{
   if(![f.valueCzk,f.mappedCzk,f.unmappedCzk].every(v=>Number.isFinite(v)&&v>=0)||Math.abs(f.valueCzk-f.mappedCzk-f.unmappedCzk)>eps(f.valueCzk))throw new RangeError("Nesouhlasí hodnota ETF.");
   const accepted=(byFund.get(key(f.isin))??[]).filter(r=>r.asOf===f.asOf&&r.source===f.source);
   const usable=f.mappedCzk>0&&!!f.asOf&&!f.exposureBasis&&accepted.length>0&&accepted.every(physical);
   return {f,accepted,usable};
 });
 const evidence=new Map<string,Evidence>();
 for(const {f,accepted,usable} of acceptedFunds){
   if(!usable||!ishares(f.source))continue;
   for(const r of accepted){
     const id=exact(r.securityIsin);
     if(r.kind!=="stock"||!id||!(r.weightPct>0))continue;
     const location=normalizeIssuerLocation(r.issuerLocation),previous=evidence.get(id);
     if(!location||previous===null||(previous&&previous.location!==location)){evidence.set(id,null);continue;}
     if(previous)previous.dates.add(r.asOf);
     else evidence.set(id,{location,dates:new Set([r.asOf])});
   }
 }
 const groups=new Map<string,Group>();
 function add(location:string,part:number,kind:keyof Group){
   if(!Number.isFinite(part)||part<0)throw new RangeError("Neplatná váha lokality.");
   const g=groups.get(location)??{issuerCzk:0,linkedFundCzk:0,directCzk:0};
   g[kind]+=part;groups.set(location,g);
 }
 let issuerCzk=0,linkedFundCzk=0,directCzk=0,fundTotal=0;
 const funds=acceptedFunds.map(({f,accepted,usable})=>{
   fundTotal+=f.valueCzk;
   let own=0,linked=0;
   if(usable&&(ishares(f.source)||otherOfficial(f.source))){
     for(const r of accepted){
       if(r.kind!=="stock"||!(r.weightPct>0))continue;
       const part=f.valueCzk*r.weightPct/100;
       if(ishares(f.source)){
         const location=normalizeIssuerLocation(r.issuerLocation);
         if(location){add(location,part,"issuerCzk");own+=part;}
       }else{
         const id=exact(r.securityIsin),e=id?evidence.get(id):null;
         if(e&&e.dates.has(r.asOf)){add(e.location,part,"linkedFundCzk");linked+=part;}
       }
     }
   }
   const classified=own+linked;
   if(classified>f.mappedCzk+eps(f.valueCzk))throw new RangeError("Lokality přesahují rozklad ETF.");
   issuerCzk+=own;linkedFundCzk+=linked;
   return {isin:f.isin,symbol:f.symbol,valueCzk:f.valueCzk,classifiedCzk:classified,issuerCzk:own,linkedFundCzk:linked,unknownCzk:Math.max(0,f.valueCzk-classified),coveragePct:pct(classified,f.valueCzk),asOf:f.asOf,source:f.source};
 });
 let directMatched=0;
 for(const r of report.exposures){
   if(r.kind!=="stock"||r.directCzk<=0||!/^stock\|isin:[A-Z]{2}[A-Z0-9]{10}$/.test(r.key))continue;
   const e=evidence.get(r.key.slice("stock|isin:".length));
   if(e){add(e.location,r.directCzk,"directCzk");directCzk+=r.directCzk;directMatched++;}
 }
 const fundKnown=issuerCzk+linkedFundCzk,known=fundKnown+directCzk;
 if(Math.abs(fundTotal-report.fundsCzk)>eps(total)||known>total+eps(total)||fundKnown+report.estimatedProxyCzk>report.fundsCzk+eps(total)||directCzk>report.directCzk+eps(total))throw new RangeError("Lokality nezachovávají hodnotu portfolia.");
 const locations=[...groups].map(([location,g])=>({location,...g,valueCzk:g.issuerCzk+g.linkedFundCzk+g.directCzk})).filter(r=>r.valueCzk>0).map(r=>({...r,weightPct:pct(r.valueCzk,total)})).sort((a,b)=>b.valueCzk-a.valueCzk||a.location.localeCompare(b.location));
 if(Math.abs(locations.reduce((s,r)=>s+r.valueCzk,0)-known)>eps(total))throw new RangeError("Nesouhlasí součet lokalit.");
 const dates=[...new Set([...evidence.values()].flatMap(e=>e?[...e.dates]:[]))].sort();
 return {totalCzk:total,knownCzk:known,unknownCzk:Math.max(0,total-known),coveragePct:pct(known,total),issuerCzk,linkedFundCzk,directCzk,directMatched,
   directUnknownCzk:Math.max(0,report.directCzk-directCzk),proxyUnknownCzk:report.estimatedProxyCzk,
   attestedIsins:[...evidence.values()].filter(Boolean).length,blockedIsins:[...evidence.values()].filter(e=>e===null).length,evidenceStart:dates[0]??null,evidenceEnd:dates.at(-1)??null,locations,funds};
}
