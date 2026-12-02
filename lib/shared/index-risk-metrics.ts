export type RiskPricePoint={date:string;close:number};
const DAY=86400000;
function time(date:string){
  const n=Date.parse(date+"T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===date?n:NaN;
}
export function indexRiskMetrics(points:readonly RiskPricePoint[],start:string,end:string){
  if(!Number.isFinite(time(start))||!Number.isFinite(time(end))||start>end)throw new RangeError("Neplatné období rizika.");
  const rows=points.filter(p=>p.date>=start&&p.date<=end).slice().sort((a,b)=>a.date.localeCompare(b.date));
  if(rows.length<2||rows[0].date!==start||rows[rows.length-1].date!==end)return null;
  let peak=rows[0],worstPeak=peak,trough=peak,recoveredAt:string|null=null;
  let maxDrawdownPct=0,previousTime=-Infinity,gaps=0;
  let mean=0,m2=0,n=0;
  const drawdowns:{date:string;pct:number}[]=[];
  for(let i=0;i<rows.length;i++){
    const row=rows[i],t=time(row.date);
    if(!Number.isFinite(t)||t<=previousTime||!Number.isFinite(row.close)||row.close<=0)
      throw new RangeError("Neplatný nebo duplicitní bod indexu.");
    if(i){
      if(t-previousTime>7*DAY)gaps++;
      const r=Math.log(row.close/rows[i-1].close);
      n++;const delta=r-mean;mean+=delta/n;m2+=delta*(r-mean);
    }
    previousTime=t;
    if(row.close>=peak.close)peak=row;
    const dd=100*(row.close/peak.close-1);
    drawdowns.push({date:row.date,pct:dd});
    if(dd<maxDrawdownPct){
      maxDrawdownPct=dd;worstPeak=peak;trough=row;recoveredAt=null;
    }else if(maxDrawdownPct<0&&recoveredAt===null&&row.date>trough.date&&row.close>=worstPeak.close){
      recoveredAt=row.date;
    }
  }
  const days=(time(end)-time(start))/DAY;
  const ratio=rows[rows.length-1].close/rows[0].close;
  const cagr=days>=365?100*(Math.pow(ratio,365.2425/days)-1):null;
  // Daily close sample volatility is only a convention. Long calendar gaps
  // invalidate it rather than treating a multi-week move as one daily return.
  const volatilityPct=n>=20&&gaps===0?100*Math.sqrt(Math.max(0,m2/(n-1))*252):null;
  return {start,end,observations:rows.length,gaps,returnPct:100*(ratio-1),cagr,volatilityPct,
    maxDrawdownPct,peakDate:maxDrawdownPct<0?worstPeak.date:null,troughDate:maxDrawdownPct<0?trough.date:null,
    recoveredAt,daysToRecovery:recoveredAt?(time(recoveredAt)-time(worstPeak.date))/DAY:null,
    currentDrawdownPct:drawdowns[drawdowns.length-1].pct,drawdowns};
}
