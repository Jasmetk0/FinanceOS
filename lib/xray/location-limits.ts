import {normalizeIssuerLocation} from "./issuer-location.ts";
import type {calculateIssuerLocations} from "./issuer-location-exposure.ts";
import type {LookthroughStatus} from "./lookthrough-limits.ts";
export type LocationLimit={location:string;label:string;maxWeightPct:number};
const KEY="financeos.xray.location-limits.v1",EVENT="financeos:xray-location-limits";
let fallback="[]",sessionOnly=false;
export function normalizeLocationLimits(input:unknown):LocationLimit[]{
 if(!Array.isArray(input))return [];
 const result=new Map<string,LocationLimit>();
 for(const item of input){
   if(!item||typeof item!=="object")continue;
   const {location,maxWeightPct}=item as Record<string,unknown>;
   const label=normalizeIssuerLocation(location);
   if(!label||typeof maxWeightPct!=="number"||!Number.isFinite(maxWeightPct)||maxWeightPct<=0||maxWeightPct>100)continue;
   result.set(label,{location:label,label,maxWeightPct});
   if(result.size>=500)break;
 }
 return [...result.values()].sort((a,b)=>a.location.localeCompare(b.location));
}
export function parseLocationLimits(raw:string){try{return normalizeLocationLimits(JSON.parse(raw));}catch{return [];}}
export function serverLocationLimits(){return "[]";}
export function readLocationLimits(){
 if(typeof window==="undefined")return "[]";
 if(sessionOnly)return fallback;
 try{return window.localStorage.getItem(KEY)??"[]";}catch{return fallback;}
}
export function subscribeLocationLimits(callback:()=>void){
 const onStorage=(e:StorageEvent)=>{if(e.key===KEY||e.key===null){sessionOnly=false;callback();}};
 window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveLocationLimits(limits:LocationLimit[]){
 fallback=JSON.stringify(normalizeLocationLimits(limits));
 try{window.localStorage.setItem(KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
 window.dispatchEvent(new Event(EVENT));
}
export function evaluateLocationLimits(report:ReturnType<typeof calculateIssuerLocations>,limits:readonly LocationLimit[]){
 const total=report.totalCzk,unknown=report.unknownCzk,known=report.locations.reduce((s,r)=>s+r.valueCzk,0);
 const eps=Math.max(1e-6,total*1e-10);
 if(![total,unknown,known,report.knownCzk].every(v=>Number.isFinite(v)&&v>=0)||
    Math.abs(known+unknown-total)>eps||Math.abs(known-report.knownCzk)>eps||
    report.locations.some(r=>normalizeIssuerLocation(r.location)!==r.location||!Number.isFinite(r.valueCzk)||r.valueCzk<0)||
    new Set(report.locations.map(r=>r.location)).size!==report.locations.length)
   throw new RangeError("Nesouhlasí geografický základ X-Ray.");
 const map=new Map(report.locations.map(r=>[r.location,r.valueCzk]));
 const pct=(n:number)=>total>0?100*n/total:null;
 return {unknownPct:pct(unknown),checks:limits.map(l=>{
   const knownCzk=map.get(l.location)??0,knownPct=pct(knownCzk),possiblePct=pct(Math.min(total,knownCzk+unknown));
   const status:LookthroughStatus=knownPct===null||possiblePct===null?"unavailable":knownPct>l.maxWeightPct+1e-9?"over-recorded":possiblePct>l.maxWeightPct+1e-9?"uncertain":"within-snapshot";
   return {...l,knownCzk,knownPct,possiblePct,status};
 })};
}
