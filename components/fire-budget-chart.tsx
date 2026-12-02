"use client";
import {useState} from "react";
import {fireBudgetChartData} from "@/lib/simulator/fire-budget-chart";
import type {RetirementRiskResult} from "@/lib/simulator/risk";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
export function FireBudgetChart({results,currentAge,retirementYear}:{results:readonly RetirementRiskResult[];currentAge:number;retirementYear:number}){
 const [year,setYear]=useState(retirementYear);
 const chart=fireBudgetChartData(results,year);
 if(!chart)return <p role="status" className="text-xs text-[var(--warning)]">Graf nelze zobrazit pro tyto výsledky.</p>;
 const x=(i:number)=>64+i/Math.max(1,chart.years)*624;
 const ticks=Array.from(new Set([0,Math.floor(chart.years/2),chart.years]));
 return <section aria-label="Vývoj kapitálu Monte Carlo podle věku" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h4 className="text-sm font-semibold">Vývoj kapitálu podle věku</h4>
  <div className="finance-scrollbar overflow-x-auto">
   <svg viewBox="0 0 720 212" role="img" aria-label="Mediány a pásma P10 až P90 kapitálu" className="block min-w-[400px] w-full">
    {[0,.25,.5,.75,1].map(f=><g key={f}><line x1="64" x2="688" y1={180-f*156} y2={180-f*156} stroke="currentColor" opacity=".12"/><text x="58" y={184-f*156} textAnchor="end" fontSize="10" fill="currentColor">{(chart.max/1e6*f).toLocaleString("cs-CZ",{maximumFractionDigits:2})} M</text></g>)}
    {chart.series.map(s=><polygon key={s.label} fill={s.color} opacity=".09" points={[...s.points.map(p=>p.x+","+p.highY),...s.points.slice().reverse().map(p=>p.x+","+p.lowY)].join(" ")}/>)}
    <line x1={x(retirementYear)} x2={x(retirementYear)} y1="24" y2="180" stroke="currentColor" strokeDasharray="5 4" opacity=".5"/>
    <line x1={x(year)} x2={x(year)} y1="24" y2="180" stroke="currentColor" opacity=".45"/>
    {chart.series.map(s=><g key={s.label}><polyline fill="none" stroke={s.color} strokeWidth="2.5" points={s.points.map(p=>p.x+","+p.medianY).join(" ")}/><circle cx={x(year)} cy={s.points[year].medianY} r="4" fill={s.color}/></g>)}
    {ticks.map(i=><text key={i} x={x(i)} y="202" fill="currentColor" fontSize="10" textAnchor="middle">{currentAge+i} let</text>)}
   </svg>
  </div>
  <label className="block text-xs">Věk pro zobrazení kapitálu: <strong data-fire-budget-selected-age>{currentAge+year}</strong> let<input aria-label="Věk pro zobrazení kapitálu" type="range" min="0" max={chart.years} step="1" value={year} onChange={e=>setYear(Number(e.target.value))} className="mt-1 w-full accent-[var(--accent)]"/></label>
  <button type="button" className="finance-action" onClick={()=>setYear(retirementYear)}>Přejít na zahájení čerpání</button>
  <div className="grid gap-2 sm:grid-cols-3">{chart.series.map(s=><div key={s.label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs"><span aria-hidden="true" style={{color:s.color}}>● </span>{s.label}</p><p className="text-lg font-semibold tabular-nums">{money(s.selected.medianRealCzk)}</p><p className="text-xs text-[var(--muted)]">P10–P90: {money(s.selected.p10RealCzk)} – {money(s.selected.p90RealCzk)}</p><p className="text-xs text-[var(--muted)]">Dosavadní výběry: {s.selected.fundedThroughYearPct.toLocaleString("cs-CZ",{maximumFractionDigits:2})} %</p></div>)}</div>
  <p className="text-xs leading-5 text-[var(--muted)]">Kapitál v kupní síle počátku modelu. Plné čáry jsou mediány a průsvitná pásma P10–P90; přerušovaná svislice označuje začátek čerpání. Percentily jednotlivých let netvoří jeden skutečný tržní průběh. Před čerpáním jsou dosavadní výběry pokryty automaticky, protože ještě žádné nejsou požadovány.</p>
 </section>;
}
