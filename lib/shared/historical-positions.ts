import {validCalendarDate} from "./time-machine.ts";
export const HISTORICAL_POSITION_LIMIT=500;
type Source={assetId:string;symbol:string;netTradeQuantity:number|null;exactCloseCzk:number|null;estimatedValueCzk:number|null;missingQuantityCount:number;otherQuantityEvents:number};
type Point={quantity:number|null;closeCzk:number|null;valueCzk:number|null;missingQuantityCount:number;otherQuantityEvents:number};
type Row={assetId:string;symbol:string;first:Point|null;last:Point|null};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const positive=(v:unknown):v is number=>finite(v)&&v>0;
const count=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const text=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=512;
const fail=()=>new RangeError("Invalid historical position evidence");
function point(r:Source):Point{
 return {quantity:finite(r.netTradeQuantity)&&r.missingQuantityCount===0&&r.otherQuantityEvents===0?r.netTradeQuantity:null,
  closeCzk:positive(r.exactCloseCzk)?r.exactCloseCzk:null,valueCzk:positive(r.estimatedValueCzk)?r.estimatedValueCzk:null,
  missingQuantityCount:r.missingQuantityCount,otherQuantityEvents:r.otherQuantityEvents};
}
/** Symmetric two-endpoint attribution: split the interaction term equally.
 * This is a mathematical decomposition of estimated values, not realized P&L,
 * trade cash flow, FX attribution or a time-weighted investment return. */
export function decomposeHistoricalValue(first:Point|null,last:Point|null){
 if(!first||!last||!positive(first.quantity)||!positive(last.quantity)||!positive(first.closeCzk)||!positive(last.closeCzk)||
   !positive(first.valueCzk)||!positive(last.valueCzk)||first.missingQuantityCount!==0||last.missingQuantityCount!==0||
   first.otherQuantityEvents!==0||last.otherQuantityEvents!==0||
   first.valueCzk!==first.quantity*first.closeCzk||last.valueCzk!==last.quantity*last.closeCzk)return null;
 const priceEffectCzk=(first.quantity/2+last.quantity/2)*(last.closeCzk-first.closeCzk);
 const quantityEffectCzk=(first.closeCzk/2+last.closeCzk/2)*(last.quantity-first.quantity);
 const changeCzk=last.valueCzk-first.valueCzk;
 const combined=priceEffectCzk+quantityEffectCzk;
 if(![priceEffectCzk,quantityEffectCzk,changeCzk,combined].every(Number.isFinite))return null;
 const tolerance=32*Number.EPSILON*Math.max(1,Math.abs(priceEffectCzk),Math.abs(quantityEffectCzk),first.valueCzk,last.valueCzk);
 if(Math.abs(combined-changeCzk)>tolerance)return null;
 return {priceEffectCzk,quantityEffectCzk,changeCzk};
}
export function buildHistoricalPositionEvidence(start:string,end:string,first:readonly Source[],last:readonly Source[]){
 const byId=new Map<string,Row>();
 for(const [side,source] of [["first",first],["last",last]] as const){
   for(const r of source){
     if(!text(r.assetId)||!text(r.symbol))throw fail();
     const current=byId.get(r.assetId)??{assetId:r.assetId,symbol:r.symbol,first:null,last:null};
     if(current[side]!==null||current.symbol!==r.symbol)throw fail();
     current[side]=point(r);byId.set(r.assetId,current);
     if(byId.size>HISTORICAL_POSITION_LIMIT)throw fail();
   }
 }
 return {schema:"financeos-historical-positions-v1" as const,start,end,rows:[...byId.values()].sort((a,b)=>a.symbol.localeCompare(b.symbol)||a.assetId.localeCompare(b.assetId))};
}
export function parseHistoricalPositions(raw:unknown,start:string,end:string){
 if(!validCalendarDate(start)||!validCalendarDate(end)||start>=end||!raw||typeof raw!=="object"||Array.isArray(raw))throw fail();
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==4||r.schema!=="financeos-historical-positions-v1"||r.start!==start||r.end!==end||!Array.isArray(r.rows)||r.rows.length>HISTORICAL_POSITION_LIMIT)throw fail();
 function readPoint(v:unknown):Point|null{
   if(v===null)return null;
   if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==5)throw fail();
   const p=v as Point;
   if(!count(p.missingQuantityCount)||!count(p.otherQuantityEvents)||
    (p.quantity!==null&&!finite(p.quantity))||(p.closeCzk!==null&&!positive(p.closeCzk))||(p.valueCzk!==null&&!positive(p.valueCzk))||
    ((p.missingQuantityCount>0||p.otherQuantityEvents>0)&&p.quantity!==null)||
    (p.valueCzk!==null&&(!positive(p.quantity)||!positive(p.closeCzk)||p.valueCzk!==p.quantity*p.closeCzk)))throw fail();
   return {quantity:p.quantity,closeCzk:p.closeCzk,valueCzk:p.valueCzk,missingQuantityCount:p.missingQuantityCount,otherQuantityEvents:p.otherQuantityEvents};
 }
 const seen=new Set<string>(),rows:Row[]=[];
 for(const v of r.rows){
   if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==4||!text(v.assetId)||!text(v.symbol)||seen.has(v.assetId))throw fail();
   const first=readPoint(v.first),last=readPoint(v.last);
   if(first===null&&last===null)throw fail();
   seen.add(v.assetId);rows.push({assetId:v.assetId,symbol:v.symbol,first,last});
 }
 const total=(side:"first"|"last")=>rows.reduce((s,v)=>s+(v[side]?.valueCzk??0),0);
 const firstTotal=total("first"),lastTotal=total("last");
 if(!finite(firstTotal)||!finite(lastTotal))throw fail();
 const firstCount=rows.filter(v=>v.first?.valueCzk!=null).length,lastCount=rows.filter(v=>v.last?.valueCzk!=null).length;
 const commonCount=rows.filter(v=>v.first?.valueCzk!=null&&v.last?.valueCzk!=null).length;
 const comparableWeights=commonCount>0&&commonCount===firstCount&&commonCount===lastCount;
 const diff=(a:number|null|undefined,b:number|null|undefined)=>a==null||b==null||!finite(b-a)?null:b-a;
 const weight=(p:Point|null,t:number)=>p?.valueCzk!=null&&t>0?p.valueCzk/t*100:null;
 return {start,end,firstCount,lastCount,commonCount,comparableWeights,rows:rows.map(v=>{
   const firstWeight=weight(v.first,firstTotal),lastWeight=weight(v.last,lastTotal);
   return {...v,firstWeight,lastWeight,quantityChange:diff(v.first?.quantity,v.last?.quantity),valueChangeCzk:diff(v.first?.valueCzk,v.last?.valueCzk),weightChangePp:comparableWeights?diff(firstWeight,lastWeight):null,attribution:decomposeHistoricalValue(v.first,v.last)};
 })};
}
