export type RiskHolding = {assetId:string;symbol:string;name:string;valueCzk:number;provider:string};
export type PositionLimit = {assetId:string;label:string;maxWeightPct:number};
export const RISK_LIMIT_KEY="financeos.direct-position-limits.v1";
const EVENT="financeos:direct-position-limits";
let fallback="[]",sessionOnly=false;

/** Positive recorded market values only. Neither a full wealth denominator nor ETF look-through. */
export function directExposure(holdings:readonly RiskHolding[]) {
  const assets=new Map<string,{assetId:string;symbol:string;name:string;providers:string[];valueCzk:number}>();
  let total=0,excludedCount=0;
  for(const row of holdings){
    if(!row.assetId||!Number.isFinite(row.valueCzk)||row.valueCzk<=0){excludedCount++;continue;}
    let asset=assets.get(row.assetId);
    if(!asset){asset={assetId:row.assetId,symbol:row.symbol,name:row.name,providers:[],valueCzk:0};assets.set(row.assetId,asset);}
    asset.valueCzk+=row.valueCzk;
    if(!asset.providers.includes(row.provider))asset.providers.push(row.provider);
    total+=row.valueCzk;
  }
  const positions=[...assets.values()].map(asset=>({...asset,weightPct:total>0?asset.valueCzk/total*100:null}))
    .sort((a,b)=>b.valueCzk-a.valueCzk||a.assetId.localeCompare(b.assetId));
  return {total,excludedCount,positions};
}
export function normalizePositionLimits(input:unknown):PositionLimit[]{
  if(!Array.isArray(input))return [];
  const limits=new Map<string,PositionLimit>();
  for(const item of input){
    if(!item||typeof item!=="object")continue;
    const {assetId,label,maxWeightPct}=item as Record<string,unknown>;
    if(typeof assetId!=="string"||!assetId.trim()||assetId.length>512||
      typeof maxWeightPct!=="number"||!Number.isFinite(maxWeightPct)||maxWeightPct<=0||maxWeightPct>100)continue;
    limits.set(assetId,{assetId,label:typeof label==="string"?label.slice(0,200):assetId,maxWeightPct});
    if(limits.size>=500)break;
  }
  return [...limits.values()];
}
export function parsePositionLimits(raw:string){try{return normalizePositionLimits(JSON.parse(raw));}catch{return [];}}
export function evaluatePositionLimits(holdings:readonly RiskHolding[],limits:readonly PositionLimit[]){
  const exposure=directExposure(holdings);
  const positions=new Map(exposure.positions.map(p=>[p.assetId,p]));
  const checks=limits.map(limit=>{
    const position=positions.get(limit.assetId);
    const weightPct=position?.weightPct??null;
    const status=weightPct===null?"unknown":weightPct>limit.maxWeightPct+1e-9?"over":"within";
    return {...limit,position,weightPct,status,
      excessCzk:position&&status==="over"?Math.max(0,position.valueCzk-exposure.total*limit.maxWeightPct/100):null};
  });
  return {...exposure,checks};
}
export function serverPositionLimits(){return "[]";}
export function readPositionLimits(){
  if(typeof window==="undefined")return "[]";
  if(sessionOnly)return fallback;
  try{return window.localStorage.getItem(RISK_LIMIT_KEY)??"[]";}catch{return fallback;}
}
export function subscribePositionLimits(callback:()=>void){
  const onStorage=(e:StorageEvent)=>{if(e.key===RISK_LIMIT_KEY||e.key===null){sessionOnly=false;callback();}};
  window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function savePositionLimits(limits:PositionLimit[]){
  fallback=JSON.stringify(normalizePositionLimits(limits));
  try{window.localStorage.setItem(RISK_LIMIT_KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
  window.dispatchEvent(new Event(EVENT));
}
