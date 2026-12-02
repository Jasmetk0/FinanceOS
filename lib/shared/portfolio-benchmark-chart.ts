import type {BenchmarkValuation} from "./portfolio-benchmark.ts";
export type BenchmarkChartSeries={id:string;name:string;points:BenchmarkValuation[]};
const DAY=86400000;
function validDate(date:string){
  const n=Date.parse(date+"T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===date;
}
export function buildBenchmarkChart(actual:readonly BenchmarkValuation[],benchmarks:readonly BenchmarkChartSeries[]){
  if(benchmarks.length<1||benchmarks.length>4)throw new RangeError("Neplatný počet benchmarků.");
  const series=[{id:"actual",name:"Portfolio · doložená ocenění",points:[...actual]},...benchmarks];
  if(new Set(series.map(s=>s.id)).size!==series.length)throw new RangeError("Duplicitní řada benchmarku.");
  const maps=series.map(s=>{
    const values=new Map<string,number>();
    for(const p of s.points){
      if(!validDate(p.date)||!Number.isFinite(p.valueCzk)||p.valueCzk<0||values.has(p.date))
        throw new RangeError("Neplatný nebo duplicitní bod grafu.");
      values.set(p.date,p.valueCzk);
    }
    return values;
  });
  const firstDates=[...maps[0].keys()].sort();
  const start=firstDates[0],end=firstDates.at(-1);
  if(!start||!end||start>=end)throw new RangeError("Chybí hraniční ocenění.");
  for(const values of maps){
    const dates=[...values.keys()].sort();
    if(dates[0]!==start||dates.at(-1)!==end||Math.abs(values.get(start)!-maps[0].get(start)!)>0.000001)
      throw new RangeError("Řady nemají shodné hraniční dny nebo počáteční hodnotu.");
  }
  const dates=[...new Set(maps.flatMap(m=>[...m.keys()]))].sort();
  let min=Infinity,max=-Infinity;
  for(const m of maps)for(const v of m.values()){min=Math.min(min,v);max=Math.max(max,v);}
  const rows=dates.map(date=>({date,values:maps.map(m=>m.get(date)??null)}));
  return {start,end,rows,min,max,series:series.map((s,i)=>({id:s.id,name:s.name,points:[...maps[i]].sort(([a],[b])=>a.localeCompare(b)).map(([date,valueCzk])=>({date,valueCzk}))})),actualCount:actual.length};
}
export function nearestBenchmarkDate(rows:readonly {date:string}[],targetMs:number){
  if(!rows.length||!Number.isFinite(targetMs))return 0;
  let lo=0,hi=rows.length-1;
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(Date.parse(rows[mid].date)<targetMs)lo=mid+1;else hi=mid;}
  return lo>0&&Math.abs(Date.parse(rows[lo-1].date)-targetMs)<=Math.abs(Date.parse(rows[lo].date)-targetMs)?lo-1:lo;
}
/** Only the modeled index paths connect points. Break even those across long gaps. */
export function benchmarkSegments(points:readonly BenchmarkValuation[]){
  const segments:BenchmarkValuation[][]=[];
  for(const p of points){
    const current=segments.at(-1);
    if(!current||Date.parse(p.date)-Date.parse(current[current.length-1].date)>7*DAY)segments.push([p]);
    else current.push(p);
  }
  return segments;
}
