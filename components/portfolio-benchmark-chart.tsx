"use client";
import {useMemo,useState,type PointerEvent} from "react";
import {buildBenchmarkChart,nearestBenchmarkDate,benchmarkSegments,type BenchmarkChartSeries} from "@/lib/shared/portfolio-benchmark-chart";
import type {BenchmarkValuation} from "@/lib/shared/portfolio-benchmark";
const colors=["#48d8ac","#92aeff","#ffc276","#f08fb8","#b8a0f4"];
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const W=1040,H=330,L=100,R=25,T=23,B=40;
const dayMs=86400000;
export function PortfolioBenchmarkChart({actual,benchmarks}:{actual:BenchmarkValuation[];benchmarks:BenchmarkChartSeries[]}){
 const data=useMemo(()=>{
   try{return {chart:buildBenchmarkChart(actual,benchmarks),error:""};}
   catch(error){return {chart:null,error:error instanceof Error?error.message:String(error)};}
 },[actual,benchmarks]);
 const [selectedDate,setSelectedDate]=useState<string|null>(null);
 const [hidden,setHidden]=useState<string[]>([]);
 const chart=data.chart;
 const geometry=useMemo(()=>{
   if(!chart)return null;
   const start=Date.parse(chart.start),duration=Date.parse(chart.end)-start;
   const padding=Math.max(1,(chart.max-chart.min)*.12,chart.max*.005);
   const bottom=Math.max(0,chart.min-padding),top=chart.max+padding;
   const x=(date:string)=>L+(W-L-R)*(Date.parse(date)-start)/duration;
   const y=(value:number)=>T+(H-T-B)*(top-value)/(top-bottom);
   const paths=chart.series.map((s,i)=>i===0?[]:benchmarkSegments(s.points).map(segment=>segment.map((p,j)=>(j?"L":"M")+x(p.date).toFixed(2)+" "+y(p.valueCzk).toFixed(2)).join(" ")));
   return {start,duration,bottom,top,x,y,paths};
 },[chart]);
 if(!chart||!geometry)return <p role="status" className="text-xs text-[var(--warning)]">{data.error}</p>;
 const {start,duration,bottom,top,x,y,paths}=geometry;
 const visible=chart.series.map(s=>!hidden.includes(s.id));
 const index=selectedDate?nearestBenchmarkDate(chart.rows,Date.parse(selectedDate)):chart.rows.length-1;
 const current=chart.rows[index];
 function onPointer(event:PointerEvent<SVGSVGElement>){
   const bounds=event.currentTarget.getBoundingClientRect();
   const pos=Math.max(0,Math.min(1,((event.clientX-bounds.left)*W/bounds.width-L)/(W-L-R)));
   setSelectedDate(chart!.rows[nearestBenchmarkDate(chart!.rows,start+pos*duration)].date);
 }
 return <div className="space-y-2" data-portfolio-benchmark-chart>
   <div className="flex flex-wrap gap-2" role="group" aria-label="Řady korunového benchmarku">
     {chart.series.map((s,i)=><button type="button" key={s.id} aria-pressed={visible[i]} className={"finance-action text-xs "+(!visible[i]?"opacity-50":"")} onClick={()=>setHidden(old=>old.includes(s.id)?old.filter(id=>id!==s.id):[...old,s.id])}><span className="inline-block h-2 w-2 rounded-full" style={{backgroundColor:colors[i]}}/>{s.name}</button>)}
   </div>
   <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
     <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto min-w-[620px] w-full touch-pan-y" role="img" aria-label="Modelové benchmarky v Kč a jednotlivá doložená ocenění portfolia" onPointerMove={onPointer}>
       {Array.from({length:5},(_,i)=>bottom+(top-bottom)*i/4).map(v=><g key={v}><line x1={L} x2={W-R} y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".12" strokeDasharray="3 5"/><text x={L-8} y={y(v)+4} textAnchor="end" fontSize="11" fill="currentColor">{money(v)}</text></g>)}
       {[0,.25,.5,.75,1].map(t=>{const date=new Date(start+Math.round(duration*t/dayMs)*dayMs).toISOString().slice(0,10);return <text key={t} x={x(date)} y={H-12} textAnchor={t===0?"start":t===1?"end":"middle"} fontSize="11" fill="currentColor">{date}</text>})}
       {chart.series.map((s,i)=>!visible[i]?null:i===0?<g key={s.id} data-benchmark-actual-points>{s.points.map(p=><circle key={p.date} cx={x(p.date)} cy={y(p.valueCzk)} r="2.8" fill={colors[0]}/>)}</g>:<g key={s.id}>{paths[i].map((path,j)=><path key={j} d={path} fill="none" stroke={colors[i]} strokeWidth="2.1" strokeLinejoin="round"/>)}</g>)}
       <g pointerEvents="none"><line x1={x(current.date)} x2={x(current.date)} y1={T} y2={H-B} stroke="currentColor" opacity=".6" strokeDasharray="3 4"/>
       {current.values.map((v,i)=>v===null||!visible[i]?null:<circle key={chart.series[i].id} cx={x(current.date)} cy={y(v)} r="5" fill={colors[i]} stroke="#0b1724" strokeWidth="1.5"/>)}</g>
     </svg>
   </div>
   <label className="block text-xs">Den v grafu: <strong>{current.date}</strong><input type="range" min={0} max={chart.rows.length-1} step={1} value={index} aria-label="Den korunového benchmarku" onChange={event=>setSelectedDate(chart.rows[Number(event.target.value)].date)} className="mt-2 block w-full accent-[var(--accent)]"/></label>
   <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-live="polite">
     {chart.series.map((s,i)=>visible[i]?<div key={s.id} className="rounded-lg border border-[var(--border)] p-2 text-xs"><p style={{color:colors[i]}}>{s.name}</p><p className="mt-1 font-semibold tabular-nums">{current.values[i]===null?"Nedoloženo pro tento den":money(current.values[i]!)}</p></div>:null)}
   </div>
   <p className="text-xs leading-5 text-[var(--muted)]">{chart.actualCount} doložených ocenění portfolia (samostatné body, bez interpolace). Indexové modely mají vlastní dostupné dny; mezery přes 7 dní se nespojují. Porovnání hodnot v konkrétní den nepředstavuje časově vážený výnos.</p>
 </div>;
}
