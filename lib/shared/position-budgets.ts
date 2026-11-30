export type BudgetKind = "purchases" | "market";
export type BudgetLimit = {assetId:string;label:string;kind:BudgetKind;capCzk:number};
export type BudgetEvidence = {assetId:string;symbol:string;name:string;provider:string;buyCount:number;knownBuyCzk:number;unpricedBuyCount:number;marketCzk:number|null};
export type BudgetData = {positions:BudgetEvidence[];unassignedBuyCount:number};
const KEY="financeos.position-budgets.v1", EVENT="financeos:position-budgets";
let fallback="[]",sessionOnly=false;
export function normalizeBudgets(input:unknown):BudgetLimit[]{
  if(!Array.isArray(input))return [];
  const result=new Map<string,BudgetLimit>();
  for(const item of input){
    if(!item||typeof item!=="object")continue;
    const {assetId,label,kind,capCzk}=item as Record<string,unknown>;
    if(typeof assetId!=="string"||!assetId.trim()||assetId.length>512||
      (kind!=="market"&&kind!=="purchases")||typeof capCzk!=="number"||
      !Number.isFinite(capCzk)||capCzk<=0||capCzk>1e12)continue;
    result.set(JSON.stringify([assetId,kind]),{assetId,label:typeof label==="string"?label.slice(0,200):assetId,kind,capCzk});
    if(result.size>=500)break;
  }
  return [...result.values()];
}
export function parseBudgets(raw:string){try{return normalizeBudgets(JSON.parse(raw));}catch{return [];}}
export function evaluateBudgets(data:BudgetData,limits:readonly BudgetLimit[]){
  const positions=new Map(data.positions.map(p=>[p.assetId,p]));
  return limits.map(limit=>{
    const evidence=positions.get(limit.assetId);
    const value=limit.kind==="purchases"?(evidence&&evidence.buyCount>evidence.unpricedBuyCount?evidence.knownBuyCzk:null):evidence?.marketCzk??null;
    const status=value===null?"unknown":value>limit.capCzk+1e-6?"over":"recorded_within";
    return {...limit,evidence,value,status,remainingRecordedCzk:value===null?null:Math.max(0,limit.capCzk-value)};
  });
}
export function serverBudgets(){return "[]";}
export function readBudgets(){
  if(typeof window==="undefined")return "[]";
  if(sessionOnly)return fallback;
  try{return window.localStorage.getItem(KEY)??"[]";}catch{return fallback;}
}
export function subscribeBudgets(callback:()=>void){
  const onStorage=(e:StorageEvent)=>{if(e.key===KEY||e.key===null){sessionOnly=false;callback();}};
  window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveBudgets(limits:BudgetLimit[]){
  fallback=JSON.stringify(normalizeBudgets(limits));
  try{window.localStorage.setItem(KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
  window.dispatchEvent(new Event(EVENT));
}
