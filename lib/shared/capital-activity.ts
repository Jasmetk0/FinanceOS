import type {LocalAnalysisPeriod} from "./local-analysis-period.ts";
import {tradeActivityScope} from "./trade-activity.ts";
export const CAPITAL_KINDS=["deposit","withdrawal","unclassified"] as const;
type Kind=typeof CAPITAL_KINDS[number];
type Row={month:string;kind:Kind;count:number;knownCount:number;knownCzk:number;legacyCount:number};
export function parseCapitalActivity(raw:unknown,period:LocalAnalysisPeriod){
 const fail=()=>new RangeError("Invalid capital activity evidence");
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw fail();
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==4||r.schema!=="financeos-capital-activity-v1"||r.period!==period||typeof r.currentMonth!=="string"||!Array.isArray(r.rows)||r.rows.length>period*6)throw fail();
 const scope=tradeActivityScope(r.currentMonth,period),rows:Row[]=[],seen=new Set<string>();
 for(const v of r.rows){
   if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==6||
      typeof v.month!=="string"||!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.month)||v.month<scope.from||v.month>=scope.until||
      !CAPITAL_KINDS.includes(v.kind)||!Number.isSafeInteger(v.count)||v.count<1||
      !Number.isSafeInteger(v.knownCount)||v.knownCount<0||v.knownCount>v.count||
      !Number.isSafeInteger(v.legacyCount)||v.legacyCount<0||v.legacyCount>v.count||
      typeof v.knownCzk!=="number"||!Number.isFinite(v.knownCzk)||(v.knownCount===0&&v.knownCzk!==0)||
      (v.kind==="unclassified"&&(v.knownCount!==0||v.knownCzk!==0||v.legacyCount!==0)))throw fail();
   const key=v.month+":"+v.kind;if(seen.has(key))throw fail();seen.add(key);
   rows.push({month:v.month,kind:v.kind,count:v.count,knownCount:v.knownCount,knownCzk:v.knownCzk,legacyCount:v.legacyCount});
 }
 function summarize(recent:boolean){
   const selected=rows.filter(v=>recent?v.month>=scope.split:v.month<scope.split);
   function total(kind:Kind){
     const x=selected.filter(v=>v.kind===kind);
     const count=x.reduce((s,v)=>s+v.count,0),knownCount=x.reduce((s,v)=>s+v.knownCount,0),knownCzk=x.reduce((s,v)=>s+v.knownCzk,0),legacyCount=x.reduce((s,v)=>s+v.legacyCount,0);
     if(![count,knownCount,legacyCount].every(Number.isSafeInteger)||!Number.isFinite(knownCzk))throw fail();
     return {count,knownCount,unknownCount:count-knownCount,knownCzk,legacyCount};
   }
   const deposit=total("deposit"),withdrawal=total("withdrawal"),unclassified=total("unclassified").count;
   const knownNet=deposit.knownCzk+withdrawal.knownCzk;
   if(!Number.isFinite(knownNet))throw fail();
   const hasEvidence=deposit.knownCount>0||withdrawal.knownCount>0;
   return {deposit,withdrawal,unclassified,knownNet:hasEvidence?knownNet:null,
      hasGaps:deposit.unknownCount>0||withdrawal.unknownCount>0||unclassified>0};
 }
 return {scope,previous:summarize(false),recent:summarize(true)};
}
