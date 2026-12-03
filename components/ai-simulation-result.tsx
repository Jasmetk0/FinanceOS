"use client";
import {simulationPresentation} from "@/lib/shared/ai-simulation-presentation";
import {AI_SIMULATION_FIELDS} from "@/lib/shared/ai-simulation-evidence";
import type {LocalFinding} from "@/lib/shared/local-analysis";
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
export function AiSimulationResult({simulation,evidence}:{simulation:unknown;evidence:readonly LocalFinding[]}){
 const data=simulationPresentation(simulation,evidence);
 if(!data)return null;
 const {points,terminal,inputs}=data;
 const max=Math.max(1,...points.flatMap(p=>[p.nominalCzk,p.realCzk,p.paidInCzk]));
 const x=(year:number)=>40+year/inputs.years*540;
 const y=(value:number)=>174-value/max*150;
 const series=[{key:"nominalCzk",name:"Nominální kapitál",color:"#16a34a",dash:undefined},{key:"realCzk",name:"Reálný kapitál",color:"#2563eb",dash:"7 3"},{key:"paidInCzk",name:"Kapitál a vklady",color:"#64748b",dash:"2 4"}] as const;
 return <section data-ai-simulation-result aria-label="Vypočtený scénář FinanceOS" className="min-w-0 space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h4 className="text-sm font-semibold">Vypočtený scénář FinanceOS</h4>
   <p className="text-xs text-[var(--muted)]">Deterministický výpočet ze schválených předpokladů, nikoli čísla z textu modelu. Hypotetický scénář bez volatility, poplatků a daní.</p>
   <dl className="grid gap-3 sm:grid-cols-2">
     {([{label:"Nominální kapitál",value:terminal.nominalCzk},{label:"Kapitál v dnešních cenách",value:terminal.realCzk},{label:"Počáteční kapitál a vklady",value:terminal.paidInCzk},{label:"Modelový měsíční výběr v dnešních Kč",value:data.monthlyWithdrawalRealCzk}]).map(item=><div key={item.label} className="min-w-0"><dt className="text-xs text-[var(--muted)]">{item.label}</dt><dd className="break-words font-semibold tabular-nums">{money(item.value)}</dd></div>)}
   </dl>
   <svg role="img" aria-label="Roční vývoj nominálního a reálného kapitálu a součtu vkladů" viewBox="0 0 600 205" className="block h-auto w-full">
     {[0,0.5,1].map(t=><g key={t}><line x1="40" x2="580" y1={y(max*t)} y2={y(max*t)} stroke="currentColor" opacity=".18"/><text x="37" y={y(max*t)+4} textAnchor="end" fill="currentColor" fontSize="10">{Math.round(t*100)} %</text></g>)}
     {series.map(s=><polyline key={s.key} points={points.map(p=>x(p.year)+","+y(p[s.key])).join(" ")} fill="none" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dash} strokeLinejoin="round"/>)}
     {[0,inputs.years].map(year=><text key={year} x={x(year)} y="194" textAnchor="middle" fill="currentColor" fontSize="11">{year} r.</text>)}
   </svg>
   <p className="text-xs text-[var(--muted)]">Svislá osa: podíl na maximu grafu ({money(max)}). Roční body; přesné částky v tabulce.</p>
   <div className="flex flex-wrap gap-3 text-xs">{series.map(s=><span key={s.key} className="inline-flex items-center gap-1"><svg viewBox="0 0 24 8" width="24" height="8" aria-hidden="true"><line x1="0" x2="24" y1="4" y2="4" stroke={s.color} strokeWidth="3" strokeDasharray={s.dash}/></svg>{s.name}</span>)}</div>
   <details className="text-xs"><summary className="cursor-pointer font-semibold">Roční tabulka ({points.length} bodů)</summary>
     <div className="mt-2 overflow-x-auto"><table className="w-full text-right tabular-nums"><thead><tr>{["Rok","Nominální kapitál","Reálný kapitál","Kapitál a vklady"].map((label,i)=><th key={label} scope="col" className={"p-2 "+(i===0?"text-left":"")}>{label}</th>)}</tr></thead><tbody>{points.map(p=><tr key={p.year} className="border-t border-[var(--border)]"><th scope="row" className="p-2 text-left">{p.year}</th><td className="whitespace-nowrap p-2">{money(p.nominalCzk)}</td><td className="whitespace-nowrap p-2">{money(p.realCzk)}</td><td className="whitespace-nowrap p-2">{money(p.paidInCzk)}</td></tr>)}</tbody></table></div>
   </details>
   <details className="text-xs"><summary className="cursor-pointer font-semibold">Předpoklady výpočtu</summary><dl className="mt-2 space-y-1">{AI_SIMULATION_FIELDS.map(f=><div key={f.key} className="flex flex-wrap justify-between gap-2"><dt>{f.label}</dt><dd className="font-semibold">{inputs[f.key].toLocaleString("cs-CZ",{maximumFractionDigits:12})}</dd></div>)}</dl></details>
   <p className="text-xs text-[var(--muted)]">Modelový výběr není garantovaný příjem ani ověřená udržitelnost čerpání.</p>
 </section>;
}
