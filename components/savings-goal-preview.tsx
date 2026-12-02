"use client";
import {useMemo,useState,useSyncExternalStore} from "react";
import {parseSavingsGoals,readSavingsGoals,serverSavingsGoals,subscribeSavingsGoals,saveSavingsGoals,updateSavingsGoalIfUnchanged,removeSavingsGoalIfUnchanged,summarizeSavingsGoals,simulateSavingsGoalAllocation,type SavingsGoal,type SavingsGoalPriority} from "@/lib/shared/savings-goal-library";
import {calculateSavingsGoal} from "@/lib/shared/savings-goal";

const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const priorityLabels:Record<SavingsGoalPriority,string>={high:"Vysoká",normal:"Běžná",low:"Nízká"};
const numeric=(s:string)=>s.trim()===""?NaN:Number(s.replace(",","."));
export function SavingsGoalPreview({asOf}:{asOf:string}){
 const raw=useSyncExternalStore(subscribeSavingsGoals,readSavingsGoals,serverSavingsGoals);
 const library=useMemo(()=>{try{return parseSavingsGoals(raw);}catch{return null;}},[raw]);
 const [budget,setBudget]=useState("");
 const summary=useMemo(()=>library?summarizeSavingsGoals(library,asOf,budget.trim()===""?null:numeric(budget)):null,[library,asOf,budget]);
 const allocation=useMemo(()=>library&&budget.trim()!==""?simulateSavingsGoalAllocation(library,asOf,numeric(budget)):null,[library,asOf,budget]);
 const [priority,setPriority]=useState<SavingsGoalPriority>("normal");
 const [baseline,setBaseline]=useState<SavingsGoal|null>(null);
 const editing=baseline?.id??null;
 const [name,setName]=useState("");
 const [message,setMessage]=useState("");
 const [target,setTarget]=useState("");
 const [reserved,setReserved]=useState("0");
 const [monthly,setMonthly]=useState("0");
 const defaultDeadline=String(Math.min(2200,Number(asOf.slice(0,4))+1))+"-12-31";
 const [deadline,setDeadline]=useState(defaultDeadline);
 const result=calculateSavingsGoal({asOf,deadline,targetCzk:numeric(target),reservedCzk:numeric(reserved),monthlyCzk:numeric(monthly)});
 function edit(goal:SavingsGoal){
   setBaseline({...goal});setPriority(goal.priority??"normal");setName(goal.name);setTarget(String(goal.targetCzk));
   setReserved(String(goal.reservedCzk));setMonthly(String(goal.monthlyCzk));setDeadline(goal.deadline);setMessage("");
 }
 function reset(){setPriority("normal");setBaseline(null);setName("");setTarget("");setReserved("0");setMonthly("0");setDeadline(defaultDeadline);setMessage("");}
 function save(){
   if(!library||!result||!name.trim())return;
   try{
     const goal={id:editing??crypto.randomUUID(),name,priority,deadline,targetCzk:numeric(target),reservedCzk:numeric(reserved),monthlyCzk:numeric(monthly)};
     // Read storage at the action boundary; the original goal baseline
     // remains unchanged even when React observes another tab's writes.
     const actual=readSavingsGoals();
     const next=updateSavingsGoalIfUnchanged(parseSavingsGoals(actual),goal,baseline);
     saveSavingsGoals(actual,next);
     setBaseline(next.records.find(g=>g.id===goal.id)!);
     setMessage("Cíl uložen v tomto prohlížeči.");
   }catch(e){setMessage(e instanceof Error?e.message:"Cíl se nepodařilo uložit.");}
 }
 function remove(goal:SavingsGoal){
   if(!library||!window.confirm("Odstranit tento životní cíl?"))return;
   try{const actual=readSavingsGoals();saveSavingsGoals(actual,removeSavingsGoalIfUnchanged(parseSavingsGoals(actual),goal));if(editing===goal.id)reset();setMessage("Cíl odstraněn.");}
   catch(e){setMessage(e instanceof Error?e.message:"Cíl se nepodařilo odstranit.");}
 }
 return <div className="space-y-4" data-savings-goal-preview>
   <div className="space-y-2 rounded-xl border border-[var(--border)] p-3" aria-label="Uložené životní cíle">
     <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Uložené životní cíle ({library?.records.length??"—"}/50)</p><button type="button" className="finance-action" onClick={reset}>Nový cíl</button></div>
     {!library?<p role="alert" className="text-xs text-[var(--warning)]">Knihovna není dostupná nebo je poškozená. Úpravy jsou zablokovány, aby se původní data nepřepsala.</p>:library.records.length?library.records.map(goal=>{
       const forecast=calculateSavingsGoal({...goal,asOf});
       return <div key={goal.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] py-2">
         <div><p className="text-sm font-semibold">{goal.name}</p><p className="text-xs text-[var(--muted)]">{money(goal.reservedCzk)} / {money(goal.targetCzk)} · {goal.deadline} · Priorita: {priorityLabels[goal.priority??"normal"]} · {forecast?(forecast.fundedByDeadline?"Model pokrývá cíl":"Model nepokrývá cíl"):"Termín již uplynul"}</p></div>
         <div className="flex gap-2"><button type="button" className="finance-action" aria-label={"Upravit cíl "+goal.name} onClick={()=>edit(goal)}>Upravit</button><button type="button" className="finance-action" aria-label={"Odstranit cíl "+goal.name} onClick={()=>remove(goal)}>Odstranit</button></div>
       </div>;
     }):<p className="text-xs text-[var(--muted)]">Zatím žádné uložené cíle.</p>}
   </div>
   {library?.records.length?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Společný rozpočet životních cílů">
     <div className="flex flex-wrap items-end justify-between gap-2">
       <div><p className="text-sm font-semibold">Společný rozpočet životních cílů</p><p className="text-xs text-[var(--muted)]">Příštích až 12 měsíčních termínů · uložené cíle</p></div>
       <label className="text-xs">Měsíční rozpočet na cíle (Kč)<input value={budget} onChange={e=>setBudget(e.target.value)} inputMode="decimal" placeholder="nepovinné" className="finance-field mt-1 h-10 w-full"/></label>
     </div>
     {summary?<><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
       {([["Cílové částky celkem",summary.targetCzk],["Již vyhrazeno",summary.reservedCzk],["Zbývá naspořit",summary.remainingCzk],["Plánované spoření v horizontu",summary.totalPlannedCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
     </div>
     <p className="text-xs text-[var(--muted)]">Model pokrývá {summary.projectedCoveredCount} cílů s neuplynulým termínem. Souhrnná chybějící částka všech cílů s neuplynulým termínem: {money(summary.futureShortfallCzk)}. Po termínu: {summary.overdueCount} cílů, z toho {summary.overdueUnfundedCount} nepokrytých podle vyhrazených částek.</p>
     {budget.trim()!==""?<p role="status" className={summary.overBudgetMonths?"text-sm text-[var(--warning)]":"text-sm"}>{summary.overBudgetMonths?("Rozpočet překročen v "+summary.overBudgetMonths+" měsíčních termínech."):"Plánované vklady se vejdou do zadaného rozpočtu."}</p>:null}
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[480px] text-left"><thead><tr><th>Termín</th><th className="text-right">Počet vkladů</th><th className="text-right">Plánované spoření</th><th className="text-right">Zbývá z rozpočtu</th></tr></thead>
       <tbody>{summary.months.map(row=><tr key={row.date}><td>{row.date}</td><td className="text-right">{row.goalCount}</td><td className="text-right tabular-nums">{money(row.plannedCzk)}</td><td className={"text-right tabular-nums "+(row.budgetRemainingCzk!==null&&row.budgetRemainingCzk<0?"text-[var(--warning)]":"")}>{money(row.budgetRemainingCzk)}</td></tr>)}</tbody>
     </table></div></>:<p role="status" className="text-xs text-[var(--muted)]">Zadej nezáporný měsíční rozpočet do 1 miliardy Kč nebo pole nech prázdné.</p>}
     <p className="text-xs leading-5 text-[var(--muted)]">Rozpočet je pouze dočasný model, není uložen. Zahrnuje plánované měsíční částky až do termínu každého cíle, i když je již pokrytý. Přebytek jednoho cíle nesnižuje chybějící částku jiného. Nezapočítává DCA, běžné výdaje ani FIRE a neověřuje dostupné peníze na účtech.</p>
   </section>:null}
   {allocation&&library?.records.length?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Model rozdělení rozpočtu podle priorit">
     <p className="text-sm font-semibold">Model rozdělení rozpočtu podle priorit</p>
     <div className="grid gap-2 sm:grid-cols-2">
       {([["Rozděleno v horizontu",allocation.totalAllocatedCzk],["Nevyužitý rozpočet v horizontu",allocation.unusedCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
     </div>
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[640px] text-left"><thead><tr><th>Cíl</th><th>Priorita</th><th className="text-right">První měsíc</th><th className="text-right">Celkem v horizontu</th><th className="text-right">Zbývá po horizontu</th></tr></thead>
       <tbody>{allocation.goals.map(g=><tr key={g.id}><td>{g.name}</td><td>{priorityLabels[g.priority]}</td><td className="text-right tabular-nums">{money(g.firstMonthCzk)}</td><td className="text-right tabular-nums">{money(g.totalAllocatedCzk)}</td><td className="text-right tabular-nums">{money(g.remainingCzk)}</td></tr>)}</tbody>
     </table></div>
     <p className="text-xs leading-5 text-[var(--muted)]">Alternativní model pro příštích až 12 měsíčních termínů: vyšší priorita má přednost, při shodě rozhoduje nejbližší termín a poté identita cíle. Nepřekročí uloženou měsíční částku ani zbývající cíl. Po naplnění nebo termínu cíle již nepřidává peníze; nevyužitý rozpočet nepřevádí do dalšího měsíce. Nejde o optimalizaci splnění všech termínů. Uložené plány ani vyhrazené peníze se nemění.</p>
   </section>:null}
   <label className="block text-xs">Priorita cíle<select aria-label="Priorita cíle" value={priority} onChange={e=>setPriority(e.target.value as SavingsGoalPriority)} className="finance-field mt-1 h-10 w-full">{Object.entries(priorityLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <label className="block text-xs">Název cíle<input value={name} onChange={e=>setName(e.target.value)} maxLength={100} placeholder="např. Bydlení" className="finance-field mt-1 h-10 w-full"/></label>
   <p className="text-xs leading-5 text-[var(--muted)]">Zkus si rozpočet na vlastní životní cíl, například bydlení, rezervu nebo cestu. Zadej jen peníze vyhrazené pro tento cíl; FinanceOS je automaticky nepřebírá z portfolia ani jiných plánů.</p>
   <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
     <label className="text-xs">Cílová částka (Kč)<input value={target} onChange={e=>setTarget(e.target.value)} inputMode="decimal" placeholder="např. 100000" className="finance-field mt-1 h-10 w-full"/></label>
     <label className="text-xs">Již vyhrazeno (Kč)<input value={reserved} onChange={e=>setReserved(e.target.value)} inputMode="decimal" className="finance-field mt-1 h-10 w-full"/></label>
     <label className="text-xs">Měsíční spoření (Kč)<input value={monthly} onChange={e=>setMonthly(e.target.value)} inputMode="decimal" className="finance-field mt-1 h-10 w-full"/></label>
     <label className="text-xs">Termín cíle<input type="date" min={asOf} max="2200-12-31" value={deadline} onChange={e=>setDeadline(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
   </div>
   {result?<div className="space-y-3" aria-live="polite">
     <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
       {([["Zbývá naspořit",result.remainingCzk],["Potřebné měsíční spoření",result.requiredMonthlyCzk],["Modelová částka k termínu",result.projectedCzk],["Chybějící částka k termínu",result.shortfallCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
     </div>
     <div className="rounded-xl border border-[var(--border)] p-3">
       <div className="flex flex-wrap justify-between gap-2 text-sm"><span>Modelové pokrytí cíle k termínu</span><strong>{result.projectedPct.toLocaleString("cs-CZ",{maximumFractionDigits:1})} %</strong></div>
       <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-[var(--border)]">
         <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]/40" style={{width:result.projectedPct+"%"}}/>
         <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]" style={{width:result.fundedPct+"%"}}/>
       </div>
       <p className="mt-2 text-xs text-[var(--muted)]">Již vyhrazeno: {result.fundedPct.toLocaleString("cs-CZ",{maximumFractionDigits:1})} %. {result.deposits} měsíčních termínů{result.firstDeposit?" od "+result.firstDeposit+" do "+result.lastDeposit:""}.</p>
       <p className="mt-2 text-sm">{result.fundedByDeadline?"Model pokrývá cílovou částku"+(result.completionDate?" k "+result.completionDate:"")+".":result.requiredMonthlyCzk===null?"Do termínu již není žádný měsíční vklad.":("Modelově chybí "+money(result.additionalMonthlyCzk)+" měsíčně.")}</p>
     </div>
   </div>:<p role="status" className="text-xs text-[var(--muted)]">Zadej kladný cíl, nezáporné částky do 1 miliardy Kč a platný termín od dneška.</p>}
   <div className="flex flex-wrap items-center gap-2"><button type="button" className="finance-action finance-action-primary" disabled={!library||!result||!name.trim()||(!editing&&library.records.length>=50)} onClick={save}>{editing?"Uložit změny cíle":"Uložit nový cíl"}</button><p role="status" className="text-xs text-[var(--muted)]">{message}</p></div>
   <p className="text-xs leading-5 text-[var(--muted)]">Nominální model bez úroku, inflace a výnosu. První vklad je první den následujícího měsíce, poslední nejpozději v termínu cíle. Cíle se ukládají do prohlížeče; v Nastavení je lze zahrnout do databázové zálohy plánů. Vyhrazené částky aktualizuj ručně a nezapočítávej stejné peníze do více cílů. Aplikace neprovádí převody.</p>
 </div>;
}
