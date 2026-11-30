export type CalibrationSeries={id:string;name:string;currency:string;basis:string;points:readonly {date:string;close:number}[]};
export const MIN_CALIBRATION_MONTHS=24;
const DAY=86400000;
function dateTime(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)
   throw new RangeError("Neplatné datum historické kalibrace.");
 return t;
}
function monthNumber(date:string){return Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;}
function daysBeforeMonthEnd(date:string){
 const t=dateTime(date),d=new Date(t);
 const next=new Date(t);next.setUTCDate(1);next.setUTCMonth(d.getUTCMonth()+1);
 return (next.getTime()-t)/DAY-1;
}
/** Common completed monthly endpoints in one native currency. A sample
 * consists of adjacent calendar-month close pairs, not multi-month gaps.
 * Expected annual simple return is the lognormal moment implied by the
 * estimated monthly mean and sample variance; it is not observed CAGR. */
export function calibrateHistoricalIndices(series:readonly CalibrationSeries[],start:string,asOf:string){
 dateTime(start);dateTime(asOf);
 if(start>=asOf||series.length<1||series.length>4||
    new Set(series.map(s=>s.id)).size!==series.length||series.some(s=>!s.id||!s.currency||s.points.length>4000))
   throw new RangeError("Vyber 1–4 unikátní indexy a platné období.");
 if(series.some(s=>s.currency!==series[0].currency))
   throw new RangeError("Kalibrace vyžaduje stejnou měnu; smíšené měny zatím nelze porovnat.");
 const maps=series.map(s=>{
   const m=new Map<string,number>();
   for(const p of s.points){
     dateTime(p.date);
     if(p.date<start||monthNumber(p.date)>=monthNumber(asOf))continue;
     if(!Number.isFinite(p.close)||p.close<=0||m.has(p.date))
       throw new RangeError("Neplatný nebo duplicitní historický kurz.");
     m.set(p.date,p.close);
   }
   return m;
 });
 const endpoints=new Map<number,string>();
 for(const d of maps[0].keys()){
   if(daysBeforeMonthEnd(d)>7||!maps.every(m=>m.has(d)))continue;
   const key=monthNumber(d),old=endpoints.get(key);
   if(!old||d>old)endpoints.set(key,d);
 }
 const months=[...endpoints.keys()].sort((a,b)=>a-b);
 const values=maps.map(()=>[] as number[]),intervals:{start:string;end:string}[]=[];
 let skippedGaps=0;
 for(let i=1;i<months.length;i++){
   if(months[i]-months[i-1]!==1){skippedGaps+=months[i]-months[i-1]-1;continue;}
   const a=endpoints.get(months[i-1])!,b=endpoints.get(months[i])!;
   maps.forEach((m,j)=>values[j].push(Math.log(m.get(b)!)-Math.log(m.get(a)!)));
   intervals.push({start:a,end:b});
 }
 const n=intervals.length;
 const base={currency:series[0].currency,count:n,skippedGaps,endpointCount:months.length,
   start:intervals[0]?.start??null,end:intervals.at(-1)?.end??null,
   requestedStart:start,asOf,intervals,
   sample:intervals.map((interval,i)=>({...interval,gross:values.map(v=>Math.exp(v[i]))}))};
 const empty=series.map(s=>({id:s.id,name:s.name,basis:s.basis,meanMonthlyLog:null,annualLogVolPct:null,annualGeometricPct:null,annualExpectedPct:null}));
 if(n<MIN_CALIBRATION_MONTHS)return {...base,metrics:empty,correlations:series.map(()=>series.map(()=>null as number|null)),reason:"Méně než 24 úplných společných měsíčních intervalů."};
 const means=values.map(v=>v.reduce((a,b)=>a+b,0)/n);
 const centered=values.map((v,i)=>v.map(x=>x-means[i]));
 const norms=centered.map(v=>Math.sqrt(v.reduce((a,b)=>a+b*b,0)));
 const metrics=series.map((s,i)=>{
   const variance=norms[i]**2/(n-1),annualLogVolPct=100*Math.sqrt(12*variance);
   const annualGeometricPct=100*Math.expm1(12*means[i]),annualExpectedPct=100*Math.expm1(12*means[i]+6*variance);
   if(![annualLogVolPct,annualGeometricPct,annualExpectedPct].every(Number.isFinite))throw new RangeError("Historické parametry přesáhly podporovaný rozsah.");
   return {id:s.id,name:s.name,basis:s.basis,meanMonthlyLog:means[i],annualLogVolPct,annualGeometricPct,annualExpectedPct};
 });
 const correlations=centered.map((a,i)=>centered.map((b,j)=>{
   if(norms[i]<=1e-12||norms[j]<=1e-12)return null;
   if(i===j)return 1;
   return Math.max(-1,Math.min(1,a.reduce((s,v,k)=>s+(v/norms[i])*(b[k]/norms[j]),0)));
 }));
 return {...base,metrics,correlations,reason:null};
}
