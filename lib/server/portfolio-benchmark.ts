import type {MarketIndexRow} from "./market-index-history";
import {getBenchmarkEvidence} from "./analytics";
import {getCzkRates} from "./fx";
import {replayBenchmark,type BenchmarkQuote} from "../shared/portfolio-benchmark";
import {selectBenchmarkWindow,type BenchmarkPeriod} from "../shared/benchmark-period";
import {calculateDietzReport} from "../shared/portfolio-dietz";
import {localPortfolioReturn} from "../shared/portfolio-local-return";
import {valuationCoverage} from "../shared/portfolio-valuation-coverage";
type Evidence=ReturnType<typeof getBenchmarkEvidence>;
export async function buildPortfolioBenchmarks(rows:MarketIndexRow[],asOf:string,evidence:Evidence,period:BenchmarkPeriod="1R"){
 const {requestedStart,start,end,commonCount}=selectBenchmarkWindow(evidence.valuations,rows,asOf,period);
 const meta={period,requestedStart,asOf,commonCount,coverage:valuationCoverage(evidence.valuations,requestedStart,asOf)};
 const unavailable=(reason:string)=>({...meta,results:[],actualPoints:[],dietz:null,dietzError:null,reason,localFallback:localPortfolioReturn(evidence,asOf,period)});
 if(!start||!end||start.date>=end.date||start.valueCzk<=0)
   return unavailable("Ve zvolených indexech a období nejsou dva společné dny s doloženým oceněním všech investičních účtů.");
 if(evidence.gapDates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||(d>start.date&&d<=end.date)))
   return unavailable("V období jsou nejasné peněžní toky nebo chybějící částky v Kč.");
 if(process.env.FINANCEOS_EXTERNAL_PRICE_FETCH==="off")
   return unavailable("Externí tržní a měnové dotazy benchmarku jsou vypnuté.");
 const flows=evidence.flows.filter(f=>f.date>start.date&&f.date<=end.date);
 const ratePromises=new Map<string,ReturnType<typeof getCzkRates>>();
 try{
   const results=await Promise.all(rows.map(async row=>{
     const quotes:BenchmarkQuote[]=await Promise.all(row.points.filter(p=>p.date>=start.date&&p.date<=end.date).map(async p=>{
       let promise=ratePromises.get(p.date);
       if(!promise){promise=getCzkRates(p.date);ratePromises.set(p.date,promise);}
       const rate=(await promise)[row.currency];
       if(!Number.isFinite(rate)||rate<=0)throw Error("Chybí historický kurz "+row.currency+" k "+p.date+".");
       return {date:p.date,levelCzk:p.close*rate};
     }));
     const result=replayBenchmark(start,end,quotes,flows);
     // Keep only Friday raw index levels for relative-risk statistics. Replay balances contain external cash flows and must not be used here.
     const weeklyQuotes=quotes.filter(q=>new Date(q.date+"T00:00:00Z").getUTCDay()===5);
     return {id:row.id,name:row.name,basis:row.basis,currency:row.currency,warning:row.warning,weeklyQuotes,...result};
   }));
   const actualPoints=evidence.valuations.filter(v=>v.date>=start.date&&v.date<=end.date&&Number.isFinite(v.valueCzk)&&v.valueCzk>=0).sort((a,b)=>a.date.localeCompare(b.date));
   let dietz:ReturnType<typeof calculateDietzReport>|null=null;
   let dietzError:string|null=null;
   try{dietz=calculateDietzReport(actualPoints,flows);}
   catch(error){dietzError=error instanceof Error?error.message:"Odhad výnosu není dostupný.";}
   return {...meta,results,actualPoints,dietz,dietzError,reason:null,localFallback:null};
 }catch(error){return unavailable(error instanceof Error?error.message:"Benchmark nelze vypočítat.");}
}
