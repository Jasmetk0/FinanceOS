export type FxPrice={date:string;close:number;source:string};
export type FxEndpoint=FxPrice&{rate:number};
const DAY=86400000;
export const FX_PERIODS=["1M","3M","1R","3R","5R","MAX"] as const;
export type FxPeriod=typeof FX_PERIODS[number];
function time(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)throw new RangeError("Neplatné datum ceny.");
 return t;
}
export function fxWindows(prices:readonly FxPrice[],asOf:string){
 const cutoff=time(asOf);
 const rows=prices.filter(p=>time(p.date)<cutoff).slice().sort((a,b)=>a.date.localeCompare(b.date));
 if(rows.some((p,i)=>!Number.isFinite(p.close)||p.close<=0||!p.source||(i>0&&p.date===rows[i-1].date)))throw new RangeError("Neplatná nebo duplicitní cena.");
 const end=rows.at(-1)??null;
 return FX_PERIODS.map(period=>{
   if(!end||rows.length<2)return {period,start:null,end,reason:"Nedostatek uzavřených denních cen."};
   const date=new Date(time(end.date)),day=date.getUTCDate();
   const months=period==="1M"?1:period==="3M"?3:period==="1R"?12:period==="3R"?36:period==="5R"?60:120;
   date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()-months);
   date.setUTCDate(Math.min(day,new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()));
   const requested=date.getTime();
   const start=rows.find(p=>time(p.date)>=requested&&p.date<end.date)??null;
   if(!start||(period!=="MAX"&&time(start.date)-requested>7*DAY))return {period,start:null,end,reason:"Chybí cena u požadovaného začátku období."};
   if(start.source!==end.source)return {period,start:null,end,reason:"Hraniční ceny mají různé zdroje."};
   return {period,start,end,reason:null};
 });
}
/** Exact multiplicative price/FX decomposition. The interaction is explicit,
 * not silently allocated to either component. Rates are CZK per quote unit. */
export function decomposeFxReturn(start:FxEndpoint,end:FxEndpoint){
 if(time(start.date)>=time(end.date)||!start.source||start.source!==end.source||
    ![start.close,end.close,start.rate,end.rate].every(v=>Number.isFinite(v)&&v>0))throw new RangeError("Neplatné hraniční ceny nebo měnové kurzy.");
 const price=end.close/start.close-1,fx=end.rate/start.rate-1,interaction=price*fx;
 const startCzk=start.close*start.rate,endCzk=end.close*end.rate;
 const total=endCzk/startCzk-1;
 const result={pricePct:100*price,fxPct:100*fx,interactionPct:100*interaction,totalPct:100*total,startCzk,endCzk};
 if(!Object.values(result).every(Number.isFinite)||startCzk<=0||endCzk<=0)throw new RangeError("Neplatný měnový rozklad.");
 return result;
}
