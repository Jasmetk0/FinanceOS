import {isXRaySector,type XRayEquitySector} from "./sector-labels.ts";
import type {XRaySectorResult} from "./sector-exposure.ts";
import type {LookthroughStatus} from "./lookthrough-limits.ts";
export type SectorLimit={sector:XRayEquitySector;label:string;maxWeightPct:number};
const KEY="financeos.xray.sector-limits.v1", EVENT="financeos:xray-sector-limits";
let fallback="[]",sessionOnly=false;
export function normalizeSectorLimits(input:unknown):SectorLimit[]{
  if(!Array.isArray(input))return [];
  const result=new Map<XRayEquitySector,SectorLimit>();
  for(const entry of input){
    if(!entry||typeof entry!=="object")continue;
    const {sector,maxWeightPct}=entry as Record<string,unknown>;
    if(!isXRaySector(sector)||typeof maxWeightPct!=="number"||!Number.isFinite(maxWeightPct)||maxWeightPct<=0||maxWeightPct>100)continue;
    result.set(sector,{sector,label:sector,maxWeightPct});
  }
  return [...result.values()].sort((a,b)=>a.sector.localeCompare(b.sector));
}
export function parseSectorLimits(raw:string){try{return normalizeSectorLimits(JSON.parse(raw));}catch{return [];}}
export function serverSectorLimits(){return "[]";}
export function readSectorLimits(){
  if(typeof window==="undefined")return "[]";
  if(sessionOnly)return fallback;
  try{return window.localStorage.getItem(KEY)??"[]";}catch{return fallback;}
}
export function subscribeSectorLimits(callback:()=>void){
  const onStorage=(e:StorageEvent)=>{if(e.key===KEY||e.key===null){sessionOnly=false;callback();}};
  window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveSectorLimits(limits:SectorLimit[]){
  fallback=JSON.stringify(normalizeSectorLimits(limits));
  try{window.localStorage.setItem(KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
  window.dispatchEvent(new Event(EVENT));
}
/** Conservative scenario on recorded NAV, not live risk. The proxy is already
 * a subset of unclassified NAV. Never add it again or renormalize known sectors. */
export function evaluateSectorLimits(report:XRaySectorResult,limits:readonly SectorLimit[]){
  const total=report.denominatorCzk,unknown=report.unclassifiedCzk;
  const tolerance=Math.max(1e-6,total*1e-10);
  const known=report.sectors.reduce((sum,row)=>sum+row.totalCzk,0);
  if(!Number.isFinite(total)||total<0||!Number.isFinite(unknown)||unknown<0||
    !Number.isFinite(known)||Math.abs(known+unknown-total)>tolerance||
    !Number.isFinite(report.classifiedCzk)||Math.abs(known-report.classifiedCzk)>tolerance||
    report.sectors.some(row=>!isXRaySector(row.sector)||!Number.isFinite(row.totalCzk)||row.totalCzk<0)||
    new Set(report.sectors.map(row=>row.sector)).size!==report.sectors.length)
    throw new RangeError("Nesouhlasí základ sektorové klasifikace.");
  const pct=(n:number)=>total>0?100*n/total:null;
  const sectors=new Map(report.sectors.map(row=>[row.sector,row]));
  return {unknownPct:pct(unknown),checks:limits.map(limit=>{
    const row=sectors.get(limit.sector);
    const knownCzk=row?.totalCzk??0;
    const knownPct=pct(knownCzk),possiblePct=pct(Math.min(total,knownCzk+unknown));
    const status:LookthroughStatus=knownPct===null||possiblePct===null?"unavailable":
      knownPct>limit.maxWeightPct+1e-9?"over-recorded":possiblePct>limit.maxWeightPct+1e-9?"uncertain":"within-snapshot";
    return {...limit,knownCzk,knownPct,possiblePct,status};
  })};
}
