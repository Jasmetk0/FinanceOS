import type {MarketIndexRow} from "./market-index-history";
import {getBenchmarkEvidence} from "./analytics";
import {getCzkRates} from "./fx";
import {replayBenchmark,type BenchmarkQuote} from "../shared/portfolio-benchmark";
type Evidence=ReturnType<typeof getBenchmarkEvidence>;
export async function buildPortfolioBenchmarks(rows:MarketIndexRow[],asOf:string,evidence:Evidence){
 const cutoff=new Date(asOf+"T00:00:00Z");
 cutoff.setUTCDate(cutoff.getUTCDate()-365);
 const earliest=cutoff.toISOString().slice(0,10);
 const allDates=new Set(evidence.valuations.map(v=>v.date));
 // The last 365 days are a bounded comparison window, not a claim that
 // the whole portfolio history is present. Use the same endpoints for all
 // selected indices, and never silently omit an index with missing data.
 const common=rows[0]?.points.filter(p=>p.date>=earliest&&p.date<asOf&&allDates.has(p.date)).map(p=>p.date)??[];
 const sets=rows.slice(1).map(row=>new Set(row.points.map(p=>p.date)));
 const dates=common.filter(d=>sets.every(s=>s.has(d))).sort();
 const start=evidence.valuations.find(v=>v.date===dates[0]);
 const end=evidence.valuations.find(v=>v.date===dates.at(-1));
 if(!start||!end||start.date>=end.date||start.valueCzk<=0)
   return {results:[],actualPoints:[],reason:"Ve zvolených indexech a posledním roce nejsou dva společné dny s doloženým oceněním všech investičních účtů."};
 if(evidence.gapDates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||(d>start.date&&d<=end.date)))
   return {results:[],actualPoints:[],reason:"V období jsou nejasné peněžní toky nebo chybějící částky v Kč."};
 if(process.env.FINANCEOS_EXTERNAL_PRICE_FETCH==="off")
   return {results:[],actualPoints:[],reason:"Externí tržní a měnové dotazy benchmarku jsou vypnuté."};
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
     return {id:row.id,name:row.name,basis:row.basis,currency:row.currency,warning:row.warning,...result};
   }));
   const actualPoints=evidence.valuations.filter(v=>v.date>=start.date&&v.date<=end.date&&Number.isFinite(v.valueCzk)&&v.valueCzk>=0).sort((a,b)=>a.date.localeCompare(b.date));
   return {results,actualPoints,reason:null};
 }catch(error){return {results:[],actualPoints:[],reason:error instanceof Error?error.message:"Benchmark nelze vypočítat."};}
}
