import {benchmarkPeriodStart,type BenchmarkPeriod} from "./benchmark-period.ts";
import {calculateDietzReport} from "./portfolio-dietz.ts";
import type {BenchmarkValuation,BenchmarkFlow} from "./portfolio-benchmark.ts";

function validDate(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date;
}
type Evidence={valuations:readonly BenchmarkValuation[];flows:readonly BenchmarkFlow[];gapDates:readonly string[]};

/** Independent local window, never a comparison with an index. Opening-day
 * flows already belong to the initial valuation; current day is excluded. */
export function localPortfolioReturn(evidence:Evidence,asOf:string,period:BenchmarkPeriod){
 const requestedStart=benchmarkPeriodStart(asOf,period);
 const unavailable=(reason:string)=>({requestedStart,start:null,end:null,valuationCount:0,report:null,reason});
 if(evidence.valuations.some(v=>!validDate(v.date))||evidence.gapDates.some(d=>!validDate(d))||evidence.flows.some(f=>!validDate(f.date)))
   return unavailable("Historie obsahuje neplatné datum ocenění nebo toku.");
 const rows=evidence.valuations.filter(v=>v.date>=requestedStart&&v.date<asOf).slice().sort((a,b)=>a.date.localeCompare(b.date));
 if(rows.some((v,i)=>!Number.isFinite(v.valueCzk)||v.valueCzk<0||(i>0&&v.date===rows[i-1].date)))
   return unavailable("Ocenění v období jsou neplatná nebo duplicitní.");
 const first=rows.findIndex(v=>v.valueCzk>0);
 if(first<0||first===rows.length-1)return unavailable("Chybí dvě doložená ocenění s kladnou počáteční hodnotou.");
 const selected=rows.slice(first),start=selected[0].date,end=selected[selected.length-1].date;
 const meta={requestedStart,start,end,valuationCount:selected.length};
 if(evidence.gapDates.some(d=>d>start&&d<=end))return {...meta,report:null,reason:"V místním období jsou nejasné peněžní toky nebo chybějící částky v Kč."};
 const flows=evidence.flows.filter(f=>f.date>start&&f.date<=end);
 try{return {...meta,report:calculateDietzReport(selected,flows),reason:null};}
 catch(error){return {...meta,report:null,reason:error instanceof Error?error.message:"Místní odhad není dostupný."};}
}
