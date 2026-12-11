import {createXRayLimitsStorage} from "./limit-storage.ts";
import type {XRayConcentrationSummary} from "./concentration.ts";

export type LookthroughStatus="unavailable"|"over-recorded"|"uncertain"|"within-snapshot";
export type LookthroughLimit={key:string;label:string;maxWeightPct:number};
const KEY="financeos.xray.isin-limits.v1", EVENT="financeos:xray-isin-limits";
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
const storage=createXRayLimitsStorage(KEY,EVENT,normalizeLookthroughLimits);
export const parseLookthroughLimits=storage.parse;
export const readLookthroughLimits=storage.read;
export const serverLookthroughLimits=storage.server;
export const subscribeLookthroughLimits=storage.subscribe;
export const saveLookthroughLimits=storage.save;
export const restoreLookthroughLimits=storage.restore;
export const retryLookthroughLimits=storage.retry;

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
