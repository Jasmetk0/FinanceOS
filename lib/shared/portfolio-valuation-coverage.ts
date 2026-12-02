import type {BenchmarkValuation} from "./portfolio-benchmark.ts";
const DAY=86400000;
function day(value:string){
 const t=Date.parse(value+"T00:00:00Z");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==value)
   throw new RangeError("Neplatné datum historického pokrytí.");
 return t/DAY;
}
/** Counts calendar days with eligible local valuation evidence, not trading
 * days, transaction completeness, or certainty of historical performance. */
export function valuationCoverage(valuations:readonly BenchmarkValuation[],requestedStart:string,asOf:string){
 const start=day(requestedStart),end=day(asOf)-1;
 if(end<start)throw new RangeError("Neplatné období historického pokrytí.");
 const dates=new Set<number>();
 for(const v of valuations){
   if(!Number.isFinite(v.valueCzk)||v.valueCzk<0)continue;
   let d:number;try{d=day(v.date);}catch{continue;}
   if(d>=start&&d<=end)dates.add(d);
 }
 const sorted=[...dates].sort((a,b)=>a-b);
 const first=sorted[0],last=sorted.at(-1);
 let maxGapDays:number|null=null;
 for(let i=1;i<sorted.length;i++)maxGapDays=Math.max(maxGapDays??0,sorted[i]-sorted[i-1]);
 const iso=(d:number)=>new Date(d*DAY).toISOString().slice(0,10);
 return {requestedStart,requestedEnd:iso(end),requestedDays:end-start+1,valuationDays:sorted.length,
   first:first===undefined?null:iso(first),last:last===undefined?null:iso(last),
   daysBeforeFirst:first===undefined?null:first-start,daysAfterLast:last===undefined?null:end-last,maxGapDays};
}
