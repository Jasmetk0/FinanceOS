import type {calculateDietzReport} from "./portfolio-dietz.ts";
import {portfolioDrawdown} from "./portfolio-drawdown.ts";
type Report=ReturnType<typeof calculateDietzReport>;
const DAY=86400000;
const WEEKS_PER_YEAR=365.2425/7;
export const MIN_WEEKLY_RETURNS=26;

/** Use a fixed Friday grid, the most recent contiguous block only.
 * No forward-filling missing Friday valuations and no mixing interval lengths.
 * Rate is an explicitly user-specified annual effective hurdle, not market data. */
export function portfolioRiskAdjusted(report:Report,annualHurdlePct:number){
 if(!Number.isFinite(annualHurdlePct)||annualHurdlePct<=-100||annualHurdlePct>100)
   throw new RangeError("Neplatná roční referenční sazba.");
 if(report.linkedPct===null||report.linkedPoints.length<2)return null;
 const drawdown=portfolioDrawdown(report);
 const rows=report.linkedPoints;
 const start=rows[0],end=rows[rows.length-1];
 const duration=(Date.parse(end.date)-Date.parse(start.date))/DAY;
 const annualized=duration>=365?100*(Math.pow(end.level/start.level,365.2425/duration)-1):null;
 const cagrPct=annualized!==null&&Number.isFinite(annualized)?annualized:null;
 const calmar=cagrPct!==null&&drawdown&&drawdown.maxDrawdownPct<0?cagrPct/-drawdown.maxDrawdownPct:null;
 const fridays=rows.filter(p=>new Date(p.date+"T00:00:00Z").getUTCDay()===5);
 let first=fridays.length-1;
 while(first>0&&Date.parse(fridays[first].date)-Date.parse(fridays[first-1].date)===7*DAY)first--;
 const sample=fridays.slice(Math.max(0,first));
 const weeklyHurdle=Math.pow(1+annualHurdlePct/100,1/WEEKS_PER_YEAR)-1;
 const returns:number[]=[];
 for(let i=1;i<sample.length;i++){
   if(sample[i-1].level<=0)throw new RangeError("Nekladný výchozí index.");
   returns.push(sample[i].level/sample[i-1].level-1);
 }
 const n=returns.length;
 let volatilityPct:number|null=null,sharpe:number|null=null,sortino:number|null=null;
 if(n>=MIN_WEEKLY_RETURNS){
   const mean=returns.reduce((a,b)=>a+b,0)/n;
   const deviation=Math.sqrt(returns.reduce((a,r)=>a+(r-mean)**2,0)/(n-1));
   const excess=mean-weeklyHurdle;
   const downside=Math.sqrt(returns.reduce((a,r)=>a+Math.min(0,r-weeklyHurdle)**2,0)/n);
   const annualizer=Math.sqrt(WEEKS_PER_YEAR);
   volatilityPct=deviation*annualizer*100;
   if(deviation>1e-12)sharpe=excess/deviation*annualizer;
   if(downside>1e-12)sortino=excess/downside*annualizer;
 }
 const safe=(n:number|null)=>n!==null&&Number.isFinite(n)?n:null;
 return {cagrPct,calmar:safe(calmar),volatilityPct:safe(volatilityPct),sharpe:safe(sharpe),sortino:safe(sortino),
   weeklyCount:n,weeklyStart:sample[0]?.date??null,weeklyEnd:sample.at(-1)?.date??null,
   wholeStart:start.date,wholeEnd:end.date,annualHurdlePct,
   weeklyReason:n<MIN_WEEKLY_RETURNS?"Vyžaduje se nejméně 26 souvislých týdenních změn mezi doloženými pátky.":null};
}
