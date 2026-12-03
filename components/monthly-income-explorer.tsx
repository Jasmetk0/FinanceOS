"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useMemo,useState} from "react";
import type {IncomeEvidence,UnassignedIncomeDate} from "@/lib/server/monthly-income-evidence";
import {INCOME_BUCKETS,knownIncomeAmount,summarizeMonthlyIncome} from "@/lib/shared/monthly-income";
import {IncomeCalendarExplorer} from "@/components/income-calendar-explorer";
import {IncomeYtdExplorer} from "@/components/income-ytd-explorer";
import {DividendInstrumentExplorer} from "@/components/dividend-instrument-explorer";
import {providerLabel} from "@/lib/provider-visuals";
const labels={dividend:"Dividendy",interest:"Úroky a evidované výnosy",withholding:"Srážková daň (evidovaný tok)",reward:"Externí odměny"};
const money=(n:number)=>n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
export function MonthlyIncomeExplorer({asOf,months,rows,unassignedDates}:{asOf:string;months:string[];rows:IncomeEvidence[];unassignedDates:UnassignedIncomeDate[]}){
 const providers=useMemo(()=>[...new Set([...rows,...unassignedDates].map(r=>r.provider))].sort(),[rows,unassignedDates]);
 const [provider,setProvider]=useState<string|null>(null);
 const unassignedCount=unassignedDates.filter(r=>provider===null||r.provider===provider).reduce((sum,r)=>sum+r.count,0);
 const report=useMemo(()=>summarizeMonthlyIncome(months,rows,provider),[months,rows,provider]);
 const cell=(amount:Parameters<typeof knownIncomeAmount>[0])=>{
   const value=knownIncomeAmount(amount);
   return <>{value===null?"Nedoloženo":money(value)}{amount.missingCount>0?<span className="block text-xs text-[var(--warning)]">{amount.missingCount} bez použitelné Kč částky</span>:null}</>;
 };
 const max=Math.max(0,...report.months.flatMap(m=>[Math.abs(knownIncomeAmount(m.amounts.dividend)??0),Math.abs(knownIncomeAmount(m.amounts.interest)??0)]));
 return <section aria-label="Měsíční investiční příjmy" className="space-y-4">
  <p className="text-xs leading-5 text-[var(--muted)]">Posledních 12 kalendářních měsíců do {asOf} včetně; poslední měsíc může být neúplný. Pouze uložené transakce investičních účtů podle data v evidenci. Žádné budoucí dividendy ani odhad výnosu.</p>
  <label className="block text-xs font-semibold">Poskytovatel příjmů
   <select aria-label="Poskytovatel příjmů" className="finance-field mt-1 block w-full max-w-sm" value={provider??""} onChange={event=>setProvider(event.target.value||null)}>
    <option value="">Všichni poskytovatelé</option>{providers.map(p=><option key={p} value={p}>{providerLabel(p)}</option>)}
   </select>
  </label>
  {unassignedCount>0?<p role="status" data-income-unassigned-dates={unassignedCount} className="text-xs text-[var(--warning)]">{unassignedCount} příjmových transakcí má neplatné datum. Nelze určit jejich období; nejsou zahrnuty do měsíčních součtů.</p>:null}
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
   {INCOME_BUCKETS.map(key=><div key={key} className="rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] p-3">
    <p className="text-xs text-[var(--muted)]">{labels[key]}</p>
    <p data-income-total={key} className="mt-2 text-lg font-semibold tabular-nums">{cell(report.totals[key])}</p>
   </div>)}
  </div>
  {max>0?<div role="img" aria-label="Absolutní velikost evidovaných měsíčních dividend a úroků; znaménka jsou v tabulce" className="space-y-2">
   <p className="text-xs text-[var(--muted)]">Velikost měsíčních toků (absolutní částky); znaménka a chybějící údaje jsou v tabulce.</p>
   {report.months.map(m=><div key={m.month} className="grid grid-cols-[65px_minmax(0,1fr)] items-center gap-2 text-xs">
    <span>{m.month}</span><div className="space-y-1">
     {(["dividend","interest"] as const).map(key=><div key={key} className="h-2 rounded bg-[var(--panel-strong)]" title={labels[key]+": "+(knownIncomeAmount(m.amounts[key])===null?"Nedoloženo":money(m.amounts[key].knownCzk))}><div className="h-2 rounded" style={{width:Math.abs(knownIncomeAmount(m.amounts[key])??0)/max*100+"%",background:key==="dividend"?"var(--accent)":"var(--blue)"}}/></div>)}
    </div>
   </div>)}
   <p className="text-xs text-[var(--muted)]">Zelená: dividendy · modrá: úroky</p>
  </div>:null}
  <ScrollableAnalysisTable label="Tabulka měsíčních příjmů"><table className="finance-data-table w-full min-w-[700px] text-left">
   <thead><tr><th>Měsíc</th>{INCOME_BUCKETS.map(key=><th key={key}>{labels[key]}</th>)}</tr></thead>
   <tbody>{report.months.map(m=><tr key={m.month} data-income-month={m.month}><td>{m.month}</td>{INCOME_BUCKETS.map(key=><td key={key} className="tabular-nums">{cell(m.amounts[key])}</td>)}</tr>)}</tbody>
  </table></ScrollableAnalysisTable>
  <p className="text-xs leading-5 text-[var(--muted)]">Částky zachovávají znaménka uložených transakcí včetně oprav. Neurčujeme hrubý ani čistý příjem: poskytovatel může evidovat již zdaněnou dividendu, proto daň znovu automaticky neodečítáme. Odměny jsou samostatně, jistina ani vklady nejsou příjem. Bez evidovaných záznamů nelze tvrdit nulový skutečný příjem.</p>
  <DividendInstrumentExplorer key={asOf} asOf={asOf} provider={provider}/>
  <IncomeYtdExplorer key={"ytd:"+asOf} asOf={asOf}/>
  <IncomeCalendarExplorer key={"calendar:"+asOf} asOf={asOf} months={months} provider={provider}/>
 </section>;
}
