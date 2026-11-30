import type {calculateDietzReport} from "./portfolio-dietz.ts";
import type {RelativeBenchmark} from "./portfolio-relative-risk.ts";
import {MIN_WEEKLY_RETURNS} from "./portfolio-risk-adjusted.ts";
type Report=ReturnType<typeof calculateDietzReport>;
const DAY=86400000;
function friday(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)throw new RangeError("Neplatné datum korelace.");
 return new Date(t).getUTCDay()===5;
}
function prices(points:readonly {date:string;level:number}[],allowZero:boolean){
 const m=new Map<string,number>();
 for(const p of points){
   if(!friday(p.date))continue;
   if(!Number.isFinite(p.level)||p.level<0||(!allowZero&&p.level===0)||m.has(p.date))
     throw new RangeError("Neplatná nebo duplicitní páteční hodnota.");
   m.set(p.date,p.level);
 }
 return m;
}
/** Listwise complete sample. Every column uses the identical collection of
 * non-overlapping seven-day intervals. Missing weeks are skipped, not filled;
 * no return may span more than seven days. No cash-flow replay balances. */
export function portfolioCorrelationMatrix(report:Report,benchmarks:readonly RelativeBenchmark[]){
 if(report.linkedPct===null||report.linkedPoints.length<2)return null;
 if(benchmarks.length<1||benchmarks.length>4)throw new RangeError("Vyber 1 až 4 benchmarky.");
 const series=[{id:"actual",name:"Portfolio (odhad)",basis:"dietz"},...benchmarks.map(b=>({id:b.id,name:b.name,basis:b.basis}))];
 if(new Set(series.map(s=>s.id)).size!==series.length)throw new RangeError("Duplicitní řada korelace.");
 const maps=[prices(report.linkedPoints,true),...benchmarks.map(b=>prices(b.weeklyQuotes.map(q=>({date:q.date,level:q.levelCzk})),false))];
 const common=[...maps[0].keys()].filter(d=>maps.every(m=>m.has(d))).sort();
 const returns=maps.map(()=>[] as number[]);
 const intervals:{start:string;end:string}[]=[];
 let skippedGaps=0;
 for(let i=1;i<common.length;i++){
   const start=common[i-1],end=common[i];
   if(Date.parse(end)-Date.parse(start)!==7*DAY){skippedGaps++;continue;}
   const values=maps.map(m=>{
     const a=m.get(start)!,b=m.get(end)!;
     if(a<=0||!Number.isFinite(b/a-1))throw new RangeError("Neplatný týdenní výnos.");
     return b/a-1;
   });
   values.forEach((v,j)=>returns[j].push(v));
   intervals.push({start,end});
 }
 const n=intervals.length;
 const base={series,count:n,skippedGaps,start:intervals[0]?.start??null,end:intervals.at(-1)?.end??null};
 if(n<MIN_WEEKLY_RETURNS)return {...base,cells:series.map(()=>series.map(()=>null as number|null)),reason:"Méně než 26 úplných společných sedmidenních intervalů."};
 const centered=returns.map(r=>{const mean=r.reduce((a,b)=>a+b,0)/n;return r.map(v=>v-mean);});
 const norms=centered.map(r=>Math.sqrt(r.reduce((a,b)=>a+b*b,0)));
 const cells=centered.map((a,i)=>centered.map((b,j)=>{
   if(!Number.isFinite(norms[i])||!Number.isFinite(norms[j])||norms[i]<=1e-12||norms[j]<=1e-12)return null;
   if(i===j)return 1;
   const value=a.reduce((sum,v,k)=>sum+(v/norms[i])*(b[k]/norms[j]),0);
   return Number.isFinite(value)?Math.max(-1,Math.min(1,value)):null;
 }));
 return {...base,cells,reason:null};
}
