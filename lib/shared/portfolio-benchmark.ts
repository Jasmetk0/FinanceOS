export type BenchmarkValuation={date:string;valueCzk:number};
export type BenchmarkFlow={date:string;amountCzk:number};
export type BenchmarkQuote={date:string;levelCzk:number};
const DAY=86400000;
function validDate(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date;
}
/** Recorded daily flows after the opening valuation, executed at the next
 * available index close. No borrowing, no future FX, no dividend inference. */
export function replayBenchmark(start:BenchmarkValuation,end:BenchmarkValuation,quotes:readonly BenchmarkQuote[],flows:readonly BenchmarkFlow[]){
 if(!validDate(start.date)||!validDate(end.date)||start.date>=end.date||
    !Number.isFinite(start.valueCzk)||start.valueCzk<=0||!Number.isFinite(end.valueCzk)||end.valueCzk<0)
   throw new RangeError("Chybí platné hraniční ocenění portfolia.");
 const prices=quotes.filter(q=>q.date>=start.date&&q.date<=end.date).slice().sort((a,b)=>a.date.localeCompare(b.date));
 if(prices.length<2||prices[0].date!==start.date||prices.at(-1)?.date!==end.date)
   throw new RangeError("Chybí společné hraniční kurzy.");
 for(let i=0;i<prices.length;i++){
   const q=prices[i];
   if(!validDate(q.date)||!Number.isFinite(q.levelCzk)||q.levelCzk<=0||
     (i&&(q.date<=prices[i-1].date||Date.parse(q.date)-Date.parse(prices[i-1].date)>7*DAY)))
     throw new RangeError("Neplatná nebo příliš řídká historie benchmarku.");
 }
 const daily=new Map<string,number>();
 for(const f of flows){
   if(!validDate(f.date)||!Number.isFinite(f.amountCzk))throw new RangeError("Neplatný peněžní tok.");
   if(f.date<=start.date||f.date>end.date)continue;
   daily.set(f.date,(daily.get(f.date)??0)+f.amountCzk);
 }
 const movements=[...daily].sort(([a],[b])=>a.localeCompare(b));
 let units=start.valueCzk/prices[0].levelCzk,flowIndex=0,net=0,daysMoved=0;
 const points=[{date:start.date,valueCzk:start.valueCzk}];
 for(const q of prices.slice(1)){
   while(flowIndex<movements.length&&movements[flowIndex][0]<=q.date){
     const [date,amount]=movements[flowIndex++];
     if(date!==q.date&&amount!==0)daysMoved++;
     units+=amount/q.levelCzk;net+=amount;
     if(!Number.isFinite(units)||units*q.levelCzk<-.000001)throw new RangeError("Výběr převyšuje hodnotu modelového benchmarku.");
     units=Math.max(0,units);
   }
   points.push({date:q.date,valueCzk:units*q.levelCzk});
 }
 const finalCzk=points[points.length-1].valueCzk;
 if(!Number.isFinite(finalCzk)||!Number.isFinite(net))throw new RangeError("Neplatný výsledek benchmarku.");
 return {start:start.date,end:end.date,initialCzk:start.valueCzk,actualCzk:end.valueCzk,benchmarkCzk:finalCzk,
   differenceCzk:end.valueCzk-finalCzk,netFlowsCzk:net,daysMoved,points};
}
