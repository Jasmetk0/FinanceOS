import {indexRiskMetrics,type RiskPricePoint} from "./index-risk-metrics.ts";
const DAY=86400000;
function time(date:string){
 const n=Date.parse(date+"T00:00:00Z");
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===date?n:NaN;
}
export const HISTORICAL_WINDOWS=[
 {id:"2020",label:"Rok 2020 · pandemie",start:"2020-01-01",end:"2020-12-31"},
 {id:"2022",label:"Rok 2022 · pokles trhů",start:"2022-01-01",end:"2022-12-31"},
] as const;
/** Hypothetical index units in the native quote currency, no FX. Invest
 * at first available close in the requested period. Signed monthly cash
 * flow at first observed close of each subsequent calendar month. Reject
 * incomplete boundaries or >7-day internal gaps rather than bridge them. */
export function replayHistoricalIndex(points:readonly RiskPricePoint[],start:string,end:string,asOf:string,initial:number,monthly:number){
 const a=time(start),b=time(end),c=time(asOf);
 if(![a,b,c].every(Number.isFinite)||a>=b||b>=c)throw new RangeError("Zvol ukončené historické období před dneškem.");
 if(!Number.isFinite(initial)||initial<0||initial>1e12||!Number.isFinite(monthly)||Math.abs(monthly)>1e9)throw new RangeError("Neplatný kapitál nebo měsíční tok.");
 if(points.length>4000)throw new RangeError("Příliš dlouhá historie indexu.");
 const rows=points.filter(p=>p.date>=start&&p.date<=end).slice().sort((x,y)=>x.date.localeCompare(y.date));
 if(rows.length<2||time(rows[0].date)-a>7*DAY||b-time(rows.at(-1)!.date)>7*DAY)
   throw new RangeError("Chybí cenové body u začátku nebo konce období.");
 for(let i=0;i<rows.length;i++){
   const p=rows[i],t=time(p.date);
   if(!Number.isFinite(t)||!Number.isFinite(p.close)||p.close<=0||
      (i>0&&(t<=time(rows[i-1].date)||t-time(rows[i-1].date)>7*DAY)))
     throw new RangeError("Neplatný, duplicitní nebo chybějící cenový bod (mezera nad 7 dní).");
 }
 const first=rows[0],last=rows.at(-1)!;
 const risk=indexRiskMetrics(rows,first.date,last.date);
 if(!risk)throw new RangeError("Nedostatečná historie.");
 let balance=initial,deposits=0,withdrawn=0,shortfall=0,flowCount=0,firstShortfallDate:string|null=null;
 const result=rows.map((p,i)=>{
   let paid=0,added=0,missing=0;
   if(i){
     balance*=p.close/rows[i-1].close;
     if(p.date.slice(0,7)!==rows[i-1].date.slice(0,7)&&monthly!==0){
       flowCount++;
       if(monthly>0){added=monthly;deposits+=added;balance+=added;}
       else {paid=Math.min(balance,-monthly);missing=-monthly-paid;withdrawn+=paid;shortfall+=missing;balance-=paid;if(missing>1e-8&&firstShortfallDate===null)firstShortfallDate=p.date;}
     }
   }
   const noFlow=initial*(p.close/first.close);
   if(!Number.isFinite(balance)||!Number.isFinite(noFlow)||balance<0||![deposits,withdrawn,shortfall].every(Number.isFinite))
     throw new RangeError("Přehrávání přesáhlo podporovaný rozsah.");
   return {date:p.date,value:balance,noFlow,added,paid,missing};
 });
 const profit=balance+withdrawn-initial-deposits;
 if(!Number.isFinite(profit))throw new RangeError("Neplatný výsledek.");
 return {requestedStart:start,requestedEnd:end,start:first.date,end:last.date,initial,monthly,final:balance,deposits,withdrawn,shortfall,profit,flowCount,firstShortfallDate,risk,points:result};
}
