import {validCalendarDate} from "./time-machine.ts";
export type ConcentrationInput={assetId:string;estimatedValueCzk:number|null};
function summarize(rows:readonly ConcentrationInput[]){
 const seen=new Set<string>(),positive=new Map<string,number>();
 for(const r of rows){
   if(typeof r.assetId!=="string"||!r.assetId||seen.has(r.assetId))throw new RangeError("Invalid historical instrument identity");
   seen.add(r.assetId);
   if(typeof r.estimatedValueCzk==="number"&&Number.isFinite(r.estimatedValueCzk)&&r.estimatedValueCzk>0)positive.set(r.assetId,r.estimatedValueCzk);
 }
 const values=[...positive.values()].sort((a,b)=>b-a),total=values.reduce((s,n)=>s+n,0);
 if(!Number.isFinite(total))throw new RangeError("Invalid historical value");
 return {positive,metrics:{evidenceCount:rows.length,valuedCount:values.length,largestPct:total>0?values[0]/total*100:null,
  topThreePct:total>0?values.slice(0,3).reduce((s,n)=>s+n,0)/total*100:null,
  hhi:total>0?values.reduce((s,n)=>s+(n/total)**2,0):null}};
}
/** Only the exact same valued identities permit a direct change comparison.
 * Even identical identity coverage does not establish historical holdings. */
export function compareHistoricalConcentration(start:string,end:string,first:readonly ConcentrationInput[],last:readonly ConcentrationInput[]){
 if(!validCalendarDate(start)||!validCalendarDate(end)||start>=end)throw new RangeError("Invalid comparison dates");
 const a=summarize(first),b=summarize(last);
 const common=[...a.positive.keys()].filter(id=>b.positive.has(id)).length;
 const comparable=common>0&&common===a.positive.size&&common===b.positive.size;
 const delta=(x:number|null,y:number|null)=>comparable&&x!==null&&y!==null?y-x:null;
 return {schema:"financeos-historical-concentration-v1" as const,start,end,first:a.metrics,last:b.metrics,commonValuedCount:common,comparable,
  change:{largestPp:delta(a.metrics.largestPct,b.metrics.largestPct),topThreePp:delta(a.metrics.topThreePct,b.metrics.topThreePct),hhi:delta(a.metrics.hhi,b.metrics.hhi)}};
}
type Result=ReturnType<typeof compareHistoricalConcentration>;
export function parseHistoricalConcentration(raw:unknown,start:string,end:string):Result{
 const fail=()=>new RangeError("Invalid concentration evidence");
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw fail();
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==8||r.schema!=="financeos-historical-concentration-v1"||r.start!==start||r.end!==end||!validCalendarDate(start)||!validCalendarDate(end)||start>=end)throw fail();
 function metrics(v:unknown):Result["first"]{
   if(!v||typeof v!=="object"||Array.isArray(v))throw fail();
   const x=v as Result["first"];
   if(Object.keys(v).length!==5||!Number.isSafeInteger(x.evidenceCount)||!Number.isSafeInteger(x.valuedCount)||x.valuedCount<0||x.evidenceCount<x.valuedCount)throw fail();
   const bounded=(n:unknown,max:number)=>typeof n==="number"&&Number.isFinite(n)&&n>0&&n<=max+1e-10;
   if(x.valuedCount===0?(x.largestPct!==null||x.topThreePct!==null||x.hhi!==null):(!bounded(x.largestPct,100)||!bounded(x.topThreePct,100)||!bounded(x.hhi,1)||x.largestPct!>x.topThreePct!+1e-10))throw fail();
   return {evidenceCount:x.evidenceCount,valuedCount:x.valuedCount,largestPct:x.largestPct,topThreePct:x.topThreePct,hhi:x.hhi};
 }
 const first=metrics(r.first),last=metrics(r.last);
 if(typeof r.commonValuedCount!=="number"||!Number.isSafeInteger(r.commonValuedCount)||r.commonValuedCount<0||r.commonValuedCount>Math.min(first.valuedCount,last.valuedCount))throw fail();
 const comparable=r.commonValuedCount>0&&r.commonValuedCount===first.valuedCount&&r.commonValuedCount===last.valuedCount;
 if(r.comparable!==comparable||!r.change||typeof r.change!=="object"||Array.isArray(r.change)||Object.keys(r.change).length!==3)throw fail();
 const delta=(x:number|null,y:number|null)=>comparable&&x!==null&&y!==null?y-x:null;
 const change={largestPp:delta(first.largestPct,last.largestPct),topThreePp:delta(first.topThreePct,last.topThreePct),hhi:delta(first.hhi,last.hhi)};
 const actual=r.change as Record<string,unknown>;
 if(Object.entries(change).some(([k,v])=>actual[k]!==v))throw fail();
 return {schema:"financeos-historical-concentration-v1",start,end,first,last,commonValuedCount:r.commonValuedCount,comparable,change};
}
