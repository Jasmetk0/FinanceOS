"use client";
import {useMemo,useState,useSyncExternalStore} from "react";
import {readDcaPhases,serverDcaPhases,subscribeDcaPhases,normalizeDcaPhases} from "@/lib/shared/dca-calendar";
import {readSavingsGoals,serverSavingsGoals,subscribeSavingsGoals,parseSavingsGoals} from "@/lib/shared/savings-goal-library";
import {summarizeCombinedPlan} from "@/lib/shared/combined-plan-budget";

const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
export function CombinedPlanBudget({asOf}:{asOf:string}){
 const dca=useSyncExternalStore(subscribeDcaPhases,readDcaPhases,serverDcaPhases);
 const goals=useSyncExternalStore(subscribeSavingsGoals,readSavingsGoals,serverSavingsGoals);
 const [budget,setBudget]=useState("");
 const result=useMemo(()=>{
   try{
     const raw:unknown=JSON.parse(dca);
     if(!Array.isArray(raw))return null;
     const phases=normalizeDcaPhases(raw);
     if(phases.length!==raw.length)return null;
     return summarizeCombinedPlan(phases,parseSavingsGoals(goals),asOf,budget.trim()===""?null:Number(budget.replace(",",".")));
   }catch{return null;}
 },[dca,goals,asOf,budget]);
 return <div className="space-y-3" data-combined-plan-budget>
   <div className="flex flex-wrap items-end justify-between gap-2">
     <p className="max-w-3xl text-xs leading-5 text-[var(--muted)]">Příštích až 12 celých kalendářních měsíců. Pouze uložené DCA fáze a plánované vklady do životních cílů.</p>
     <label className="text-xs">Společný měsíční rozpočet (Kč)<input value={budget} onChange={e=>setBudget(e.target.value)} inputMode="decimal" placeholder="nepovinné" className="finance-field mt-1 h-10 w-full"/></label>
   </div>
   {result?<><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
     {([["DCA v horizontu",result.dcaCzk],["Životní cíle v horizontu",result.goalsCzk],["Celkem",result.totalCzk],["Nejnáročnější měsíc",result.peakMonthlyCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
   </div>
   {budget.trim()!==""?<p role="status" className={result.overBudgetMonths?"text-sm text-[var(--warning)]":"text-sm"}>{result.overBudgetMonths?"Rozpočet překročen v "+result.overBudgetMonths+" měsících.":"Plán se vejde do zadaného rozpočtu."}</p>:null}
   <div className="grid grid-cols-6 gap-1 sm:grid-cols-12" aria-label="Měsíční rozložení plánovaných vkladů">
     {result.rows.map(row=><div key={row.month} className="min-w-0 text-center"><div className="flex h-24 items-end justify-center"><div className="flex w-full max-w-8 flex-col overflow-hidden rounded-t" style={{height:100*row.totalCzk/Math.max(1,result.peakMonthlyCzk)+"%"}}><span className="bg-[var(--accent)]/40" style={{flex:row.goalsCzk}}/><span className="bg-[var(--accent)]" style={{flex:row.dcaCzk}}/></div></div><p className="mt-1 text-[10px] text-[var(--muted)]">{row.month.slice(5)}</p></div>)}
   </div>
   <p className="text-xs text-[var(--muted)]">Tmavší: DCA · světlejší: životní cíle</p>
   <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Měsíc</th><th className="text-right">DCA</th><th className="text-right">Životní cíle</th><th className="text-right">Celkem</th><th className="text-right">Zbývá z rozpočtu</th></tr></thead><tbody>
     {result.rows.map(row=><tr key={row.month}><td>{row.month}</td><td className="text-right tabular-nums">{money(row.dcaCzk)}</td><td className="text-right tabular-nums">{money(row.goalsCzk)}</td><td className="text-right tabular-nums">{money(row.totalCzk)}</td><td className={"text-right tabular-nums "+(row.budgetRemainingCzk!==null&&row.budgetRemainingCzk<0?"text-[var(--warning)]":"")}>{money(row.budgetRemainingCzk)}</td></tr>)}
   </tbody></table></div></>:<p role="status" className="text-xs text-[var(--warning)]">Neplatné plány nebo rozpočet. Zadej částku od 0 do 1 miliardy Kč nebo nech pole prázdné.</p>}
   <p className="text-xs leading-5 text-[var(--muted)]">Model předpokládá, že DCA a spoření na cíle jsou oddělené výdaje. Pokud tentýž vklad financuje oba, nezadávej jej dvakrát. FIRE a měsíční příspěvek cílové alokace se nepřičítají; mohly by představovat stejné investice. Rozpočet není uložen. Nejde o kontrolu skutečné hotovosti ani o automatické přerozdělení peněz.</p>
 </div>;
}
