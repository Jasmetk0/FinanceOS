import type {XRayConcentrationSummary} from "./concentration.ts";

export type LookthroughStatus="unavailable"|"over-recorded"|"uncertain"|"within-snapshot";
export type LookthroughLimit={key:string;label:string;maxWeightPct:number};
const KEY="financeos.xray.isin-limits.v1", EVENT="financeos:xray-isin-limits";
let fallback="[]",sessionOnly=false;
export const isExactStockKey=(key:string)=>/^stock\|isin:[A-Z]{2}[A-Z0-9]{10}$/.test(key);
export function normalizeLookthroughLimits(input:unknown):LookthroughLimit[]{
  if(!Array.isArray(input))return [];
  const map=new Map<string,LookthroughLimit>();
  for(const entry of input){
    if(!entry||typeof entry!=="object")continue;
    const {key,label,maxWeightPct}=entry as Record<string,unknown>;
    if(typeof key!=="string"||!isExactStockKey(key)||typeof maxWeightPct!=="number"||
      !Number.isFinite(maxWeightPct)||maxWeightPct<=0||maxWeightPct>100)continue;
    map.set(key,{key,label:typeof label==="string"?label.slice(0,200):key,maxWeightPct});
    if(map.size>=500)break;
  }
  return [...map.values()];
}
export function parseLookthroughLimits(raw:string){try{return normalizeLookthroughLimits(JSON.parse(raw));}catch{return [];}}
export function serverLookthroughLimits(){return "[]";}
export function readLookthroughLimits(){
  if(typeof window==="undefined")return "[]";
  if(sessionOnly)return fallback;
  try{return window.localStorage.getItem(KEY)??"[]";}catch{return fallback;}
}
export function subscribeLookthroughLimits(callback:()=>void){
  const onStorage=(e:StorageEvent)=>{if(e.key===KEY||e.key===null){sessionOnly=false;callback();}};
  window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveLookthroughLimits(limits:LookthroughLimit[]){
  fallback=JSON.stringify(normalizeLookthroughLimits(limits));
  try{window.localStorage.setItem(KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
  window.dispatchEvent(new Event(EVENT));
}

/** Snapshot-only envelope, NOT a bound on live exposure. Treat all proxy,
 * unmapped NAV and non-ISIN stock values as potentially matching a target.
 * Never re-normalize the known slice or merge by company name/ticker. */
export function evaluateLookthroughLimits(summary:XRayConcentrationSummary,limits:readonly LookthroughLimit[]){
  const total=summary.denominatorCzk;
  const exact=summary.positions.filter(row=>row.kind==="stock"&&isExactStockKey(row.key));
  const byKey=new Map(exact.map(row=>[row.key,row]));
  const weakStockCzk=summary.positions.filter(row=>row.kind==="stock"&&!isExactStockKey(row.key))
    .reduce((sum,row)=>sum+row.withoutProxyCzk,0);
  const uncertainCzk=summary.unresolvedCzk+summary.proxyCzk+weakStockCzk;
  const tolerance=Math.max(1e-6,total*1e-10);
  if(!Number.isFinite(total)||total<0||!Number.isFinite(uncertainCzk)||uncertainCzk<0||
    uncertainCzk+exact.reduce((s,p)=>s+p.withoutProxyCzk,0)>total+tolerance)
    throw new RangeError("Nesouhlasí základ expozic X-Ray.");
  const pct=(n:number)=>total>0?100*n/total:null;
  return {denominatorCzk:total,uncertainCzk,weakStockCzk,uncertainPct:pct(uncertainCzk),positions:exact,
    checks:limits.map(limit=>{
      const row=byKey.get(limit.key);
      const directCzk=row?.directCzk??0;
      const viaCzk=Math.max(0,(row?.withoutProxyCzk??0)-directCzk);
      const knownCzk=row?.withoutProxyCzk??0;
      const knownPct=pct(knownCzk), possiblePct=pct(Math.min(total,knownCzk+uncertainCzk));
      const status:LookthroughStatus=knownPct===null||possiblePct===null?"unavailable":
        knownPct>limit.maxWeightPct+1e-9?"over-recorded":
        possiblePct>limit.maxWeightPct+1e-9?"uncertain":"within-snapshot";
      return {...limit,knownCzk,directCzk,viaCzk,knownPct,possiblePct,status,matched:!!row};
    })};
}
