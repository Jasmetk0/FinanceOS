import type {BenchmarkValuation} from "./portfolio-benchmark.ts";
export const BENCHMARK_PERIODS=["1R","3R","5R","MAX"] as const;
export type BenchmarkPeriod=typeof BENCHMARK_PERIODS[number];
export function normalizeBenchmarkPeriod(raw:unknown):BenchmarkPeriod{
 return typeof raw==="string"&&BENCHMARK_PERIODS.includes(raw as BenchmarkPeriod)?raw as BenchmarkPeriod:"1R";
}
export function benchmarkPeriodStart(asOf:string,period:BenchmarkPeriod){
 const date=new Date(asOf+"T00:00:00Z");
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==asOf)throw new RangeError("Neplatné datum benchmarku.");
 const years=period==="MAX"?10:period==="5R"?5:period==="3R"?3:1;
 const day=date.getUTCDate(),month=date.getUTCMonth();
 date.setUTCDate(1);date.setUTCFullYear(date.getUTCFullYear()-years);
 date.setUTCDate(Math.min(day,new Date(Date.UTC(date.getUTCFullYear(),month+1,0)).getUTCDate()));
 return date.toISOString().slice(0,10);
}
export function selectBenchmarkWindow(valuations:readonly BenchmarkValuation[],rows:readonly {points:readonly {date:string;close:number}[]}[],asOf:string,period:BenchmarkPeriod){
 const requestedStart=benchmarkPeriodStart(asOf,period);
 if(!rows.length)return {requestedStart,start:null,end:null,commonCount:0};
 const sets=rows.map(row=>new Set(row.points.filter(p=>p.date>=requestedStart&&p.date<asOf&&Number.isFinite(p.close)&&p.close>0).map(p=>p.date)));
 const common=valuations.filter(v=>v.date>=requestedStart&&v.date<asOf&&Number.isFinite(v.valueCzk)&&v.valueCzk>=0&&sets.every(s=>s.has(v.date))).slice().sort((a,b)=>a.date.localeCompare(b.date));
 // Starting capital must be positive; zero-valued prior snapshots do not
 // make a valid opening balance for this particular replay model.
 const start=common.find(v=>v.valueCzk>0)??null;
 const end=common.at(-1)??null;
 return {requestedStart,start:start&&end&&start.date<end.date?start:null,end:start&&end&&start.date<end.date?end:null,commonCount:common.length};
}
