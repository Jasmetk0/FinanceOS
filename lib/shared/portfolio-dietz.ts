import type {BenchmarkValuation,BenchmarkFlow} from "./portfolio-benchmark.ts";
const DAY=86400000;
export const MAX_LINK_GAP_DAYS=31;
function day(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)
   throw new RangeError("Neplatné datum ocenění nebo toku.");
 return t/DAY;
}
type DietzResult={returnPct:number|null;netFlowsCzk:number;weightedFlowsCzk:number;weightedCapitalCzk:number;profitCzk:number;reason:string|null};
function interval(open:number,close:number,start:number,end:number,flows:readonly {day:number;amountCzk:number}[]):DietzResult{
 let net=0,weighted=0;
 for(const f of flows){net+=f.amountCzk;weighted+=f.amountCzk*(end-f.day)/(end-start);}
 const profit=close-open-net,capital=open+weighted;
 let reason:string|null=null,returnPct:number|null=null;
 if(open<=0||!Number.isFinite(capital)||capital<=0||!Number.isFinite(profit))
   reason="Nekladný nebo neplatný vážený kapitál.";
 else {
   const r=profit/capital;
   if(!Number.isFinite(r)||r < -1-1e-12||!Number.isFinite(r*100))reason="Výnos nelze bezpečně vyjádřit touto metodou.";
   else returnPct=Math.max(-1,r)*100;
 }
 return {returnPct,netFlowsCzk:net,weightedFlowsCzk:weighted,weightedCapitalCzk:capital,profitCzk:profit,reason};
}
/** End-of-day convention: opening-date flows already belong to opening
 * valuation; closing-date flows have zero weight. No invented intraday NAV.
 * Linked Dietz is an approximation, not exact TWR. Never bridge invalid
 * intervals, an exhausted portfolio, or gaps exceeding the policy limit. */
export function calculateDietzReport(valuations:readonly BenchmarkValuation[],flows:readonly BenchmarkFlow[]){
 const rows=valuations.map(v=>({day:day(v.date),valueCzk:v.valueCzk})).sort((a,b)=>a.day-b.day);
 if(rows.length<2||rows.some((v,i)=>!Number.isFinite(v.valueCzk)||v.valueCzk<0||(i>0&&v.day===rows[i-1].day)))
   throw new RangeError("Neplatná nebo nedostatečná ocenění.");
 const first=rows[0],last=rows[rows.length-1];
 const linkedPoints=[{date:new Date(first.day*DAY).toISOString().slice(0,10),level:100}];
 const dated=flows.map(f=>{
   if(!Number.isFinite(f.amountCzk))throw new RangeError("Neplatný peněžní tok.");
   return {day:day(f.date),amountCzk:f.amountCzk};
 }).filter(f=>f.day>first.day&&f.day<=last.day).sort((a,b)=>a.day-b.day);
 const whole=interval(first.valueCzk,last.valueCzk,first.day,last.day,dated);
 let factor=1,idx=0,maxGapDays=0,invalidIntervals=0,longGaps=0;
 for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i],gap=b.day-a.day;
   maxGapDays=Math.max(maxGapDays,gap);
   if(gap>MAX_LINK_GAP_DAYS)longGaps++;
   const begin=idx;
   while(idx<dated.length&&dated[idx].day<=b.day)idx++;
   const sub=interval(a.valueCzk,b.valueCzk,a.day,b.day,dated.slice(begin,idx));
   if(sub.returnPct===null||(sub.returnPct===-100&&i<rows.length-1)){invalidIntervals++;continue;}
   factor*=1+sub.returnPct/100;
   linkedPoints.push({date:new Date(b.day*DAY).toISOString().slice(0,10),level:factor*100});
 }
 const linkedReason=longGaps?"Mezi oceněními je mezera delší než "+MAX_LINK_GAP_DAYS+" dní.":
   invalidIntervals?"Některý dílčí výnos nelze bezpečně vypočítat.":
   !Number.isFinite(factor)||!Number.isFinite((factor-1)*100)||linkedPoints.some(p=>!Number.isFinite(p.level))?"Neplatný řetězený výsledek.":null;
 return {whole,linkedPct:linkedReason?null:(factor-1)*100,linkedPoints:linkedReason?[]:linkedPoints,linkedReason,intervalCount:rows.length-1,
   maxGapDays,longGaps,invalidIntervals,flowCount:dated.length,days:last.day-first.day};
}
