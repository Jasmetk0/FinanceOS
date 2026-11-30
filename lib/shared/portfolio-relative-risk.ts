import type {calculateDietzReport} from "./portfolio-dietz.ts";
import type {BenchmarkQuote} from "./portfolio-benchmark.ts";
import {MIN_WEEKLY_RETURNS} from "./portfolio-risk-adjusted.ts";
type Report=ReturnType<typeof calculateDietzReport>;
const DAY=86400000,WEEKS=365.2425/7,EPS=1e-12;
export type RelativeBenchmark={id:string;name:string;basis:string;weeklyQuotes:BenchmarkQuote[]};
function friday(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)throw new RangeError("Neplatné datum benchmarku.");
 return new Date(t).getUTCDay()===5;
}
/** Use raw CZK index levels, never the cash-flow replay balance.
 * Compare exact common Fridays in the latest contiguous block. */
export function relativeBenchmarkMetrics(report:Report,quotes:readonly BenchmarkQuote[],annualHurdlePct:number){
 if(!Number.isFinite(annualHurdlePct)||annualHurdlePct<=-100||annualHurdlePct>100)
   throw new RangeError("Neplatná roční referenční sazba.");
 if(report.linkedPct===null||report.linkedPoints.length<2)return null;
 const prices=new Map<string,number>();
 for(const q of quotes){
   if(!friday(q.date))continue;
   if(!Number.isFinite(q.levelCzk)||q.levelCzk<=0||prices.has(q.date))throw new RangeError("Neplatná nebo duplicitní páteční hodnota indexu.");
   prices.set(q.date,q.levelCzk);
 }
 const portfolioDates=new Set<string>();
 const common=report.linkedPoints.filter(p=>{
   if(!friday(p.date))return false;
   if(!Number.isFinite(p.level)||p.level<0||portfolioDates.has(p.date))throw new RangeError("Neplatná páteční hodnota portfolia.");
   portfolioDates.add(p.date);return prices.has(p.date);
 }).sort((a,b)=>a.date.localeCompare(b.date));
 let first=common.length-1;
 while(first>0&&Date.parse(common[first].date)-Date.parse(common[first-1].date)===7*DAY)first--;
 const sample=common.slice(Math.max(0,first));
 const n=Math.max(0,sample.length-1);
 const meta={weeklyCount:n,start:sample[0]?.date??null,end:sample.at(-1)?.date??null};
 const empty={beta:null,alphaPct:null,correlation:null,rSquared:null,trackingErrorPct:null,informationRatio:null,activeReturnPct:null};
 if(n<MIN_WEEKLY_RETURNS)return {...meta,...empty,reason:"Méně než 26 souvislých týdenních změn na společných pátcích."};
 const p:number[]=[],b:number[]=[];
 for(let i=1;i<sample.length;i++){
   const prev=sample[i-1],next=sample[i];
   if(prev.level<=0)throw new RangeError("Nekladná výchozí hodnota portfolia.");
   const pr=next.level/prev.level-1,br=prices.get(next.date)!/prices.get(prev.date)!-1;
   if(!Number.isFinite(pr)||!Number.isFinite(br))throw new RangeError("Neplatný týdenní výnos.");
   p.push(pr);b.push(br);
 }
 const meanP=p.reduce((a,v)=>a+v,0)/n,meanB=b.reduce((a,v)=>a+v,0)/n;
 const active=p.map((v,i)=>v-b[i]),meanA=meanP-meanB;
 let varP=0,varB=0,cov=0,varA=0;
 for(let i=0;i<n;i++){
   varP+=(p[i]-meanP)**2;varB+=(b[i]-meanB)**2;
   cov+=(p[i]-meanP)*(b[i]-meanB);varA+=(active[i]-meanA)**2;
 }
 varP/=n-1;varB/=n-1;cov/=n-1;varA/=n-1;
 const sdP=Math.sqrt(varP),sdB=Math.sqrt(varB),sdA=Math.sqrt(varA);
 const hurdle=Math.pow(1+annualHurdlePct/100,1/WEEKS)-1;
 const beta=sdB>EPS?cov/varB:null;
 const alphaPct=beta===null?null:100*WEEKS*((meanP-hurdle)-beta*(meanB-hurdle));
 const correlation=sdP>EPS&&sdB>EPS?Math.max(-1,Math.min(1,cov/(sdP*sdB))):null;
 const finite=(v:number|null)=>v!==null&&Number.isFinite(v)?v:null;
 return {...meta,beta:finite(beta),alphaPct:finite(alphaPct),correlation:finite(correlation),
   rSquared:finite(correlation===null?null:correlation**2),
   trackingErrorPct:finite(100*Math.sqrt(WEEKS)*sdA),
   informationRatio:finite(sdA>EPS?meanA/sdA*Math.sqrt(WEEKS):null),
   activeReturnPct:finite(meanA*WEEKS*100),reason:null};
}
