"use client";
import {useMemo,useState,useSyncExternalStore} from "react";
import {readDcaPhases,serverDcaPhases,subscribeDcaPhases,normalizeDcaPhases} from "@/lib/shared/dca-calendar";
import {readSavingsGoals,serverSavingsGoals,subscribeSavingsGoals,parseSavingsGoals} from "@/lib/shared/savings-goal-library";
import {summarizeCombinedPlan,compareCombinedFundingOrders,compareFireContributionWithPlan,type CombinedFundingOrder} from "@/lib/shared/combined-plan-budget";

import {FireBudgetRisk} from "@/components/fire-budget-risk";
import {projectFireBudgetImpact} from "@/lib/simulator/fire-budget-impact";
import {readFireLibrary,serverFireLibrary,subscribeFireLibrary,parseFireLibrary} from "@/lib/simulator/fire-scenario-library";

const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
export function CombinedPlanBudget({asOf}:{asOf:string}){
 const dca=useSyncExternalStore(subscribeDcaPhases,readDcaPhases,serverDcaPhases);
 const goals=useSyncExternalStore(subscribeSavingsGoals,readSavingsGoals,serverSavingsGoals);
 const fireRaw=useSyncExternalStore(subscribeFireLibrary,readFireLibrary,serverFireLibrary);
 const fireLibrary=useMemo(()=>{try{return parseFireLibrary(fireRaw);}catch{return null;}},[fireRaw]);
 const [fireId,setFireId]=useState("");
 const [showImpact,setShowImpact]=useState(false);
 const [budget,setBudget]=useState("");
 const [horizon,setHorizon]=useState(12);
 const [budgetGrowth,setBudgetGrowth]=useState("0");
 const [showAllocation,setShowAllocation]=useState(false);
 const [fundingOrder,setFundingOrder]=useState<CombinedFundingOrder>("dca-first");
 const result=useMemo(()=>{
   try{
     const raw:unknown=JSON.parse(dca);
     if(!Array.isArray(raw))return null;
     const phases=normalizeDcaPhases(raw);
     if(phases.length!==raw.length)return null;
     return summarizeCombinedPlan(phases,parseSavingsGoals(goals),asOf,budget.trim()===""?null:Number(budget.replace(",",".")),horizon,budgetGrowth.trim()===""?NaN:Number(budgetGrowth.replace(",",".")));
   }catch{return null;}
 },[dca,goals,asOf,budget,horizon,budgetGrowth]);
 const fundingComparison=useMemo(()=>{
   if(!showAllocation||budget.trim()==="")return null;
   try{
     const raw:unknown=JSON.parse(dca);
     if(!Array.isArray(raw))return null;
     const phases=normalizeDcaPhases(raw);
     if(phases.length!==raw.length)return null;
     return compareCombinedFundingOrders(phases,parseSavingsGoals(goals),asOf,Number(budget.replace(",",".")),horizon,budgetGrowth.trim()===""?NaN:Number(budgetGrowth.replace(",",".")));
   }catch{return null;}
 },[showAllocation,dca,goals,asOf,budget,horizon,budgetGrowth]);
 const allocation=fundingComparison?(fundingOrder==="dca-first"?fundingComparison.dcaFirst:fundingComparison.goalsFirst):null;
 const fireScenario=fireLibrary?.records.find(s=>s.id===fireId);
 const comparison=result&&fireScenario?compareFireContributionWithPlan(result,fireScenario.inputs.monthlyContributionCzk,fireScenario.inputs.retirementAfterYears):null;
 // At most 1200 deterministic monthly steps; direct computation avoids
 // a React Compiler dependency mismatch on derived scenario objects.
 const impact=(()=>{
   if(!showImpact||!allocation||!fireScenario)return null;
   try{return projectFireBudgetImpact(fireScenario.inputs,allocation.months,horizon);}catch{return null;}
 })();
 return <div className="space-y-3" data-combined-plan-budget>
   <div className="flex flex-wrap items-end justify-between gap-2">
     <p className="max-w-3xl text-xs leading-5 text-[var(--muted)]">Příštích až {horizon} celých kalendářních měsíců, nejpozději do konce roku 2200. Pouze uložené DCA fáze a plánované vklady do životních cílů.</p>
     <label className="text-xs">Horizont rozpočtu<select value={horizon} onChange={e=>setHorizon(Number(e.target.value))} className="finance-field mt-1 h-10 w-full">{[12,24,36,60].map(n=><option key={n} value={n}>{n/12} {n===12?"rok":n===60?"let":"roky"}</option>)}</select></label>
     <label className="text-xs">Společný měsíční rozpočet (Kč)<input value={budget} onChange={e=>setBudget(e.target.value)} inputMode="decimal" placeholder="nepovinné" className="finance-field mt-1 h-10 w-full"/></label>
     <label className="text-xs">Roční změna rozpočtu (%)<input type="text" inputMode="decimal" value={budgetGrowth} onChange={e=>setBudgetGrowth(e.target.value)} className="finance-field mt-1 h-10 w-full" /></label>
   </div>
   {result?<><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
     {([["DCA v horizontu",result.dcaCzk],["Životní cíle v horizontu",result.goalsCzk],["Celkem",result.totalCzk],["Nejnáročnější měsíc",result.peakMonthlyCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
   </div>
   {result.totalBudgetCzk!==null?<div className="rounded-xl border border-[var(--border)] p-3 text-sm">Rozpočet za celý horizont: <strong>{money(result.totalBudgetCzk)}</strong> · poslední měsíc: <strong>{money(result.monthlyBudgetCzk.at(-1)??null)}</strong></div>:null}
   {budget.trim()!==""?<p role="status" className={result.overBudgetMonths?"text-sm text-[var(--warning)]":"text-sm"}>{result.overBudgetMonths?"Rozpočet překročen v "+result.overBudgetMonths+" měsících.":"Plán se vejde do zadaného rozpočtu."}</p>:null}
   <div className="grid grid-cols-6 gap-1 sm:grid-cols-12" aria-label="Prvních 12 měsíců plánovaných vkladů">
     {result.rows.slice(0,12).map(row=><div key={row.month} className="min-w-0 text-center"><div className="flex h-24 items-end justify-center"><div className="flex w-full max-w-8 flex-col overflow-hidden rounded-t" style={{height:100*row.totalCzk/Math.max(1,result.peakMonthlyCzk)+"%"}}><span className="bg-[var(--accent)]/40" style={{flex:row.goalsCzk}}/><span className="bg-[var(--accent)]" style={{flex:row.dcaCzk}}/></div></div><p className="mt-1 text-[10px] text-[var(--muted)]">{row.month.slice(5)}</p></div>)}
   </div>
   <p className="text-xs text-[var(--muted)]">Prvních nejvýše 12 měsíců · tmavší: DCA · světlejší: životní cíle</p>
   <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Měsíc</th><th className="text-right">DCA</th><th className="text-right">Životní cíle</th><th className="text-right">Celkem</th><th className="text-right">Zbývá z rozpočtu</th><th className="text-right">Rozpočet</th></tr></thead><tbody>
     {result.rows.map((row,index)=><tr key={row.month}><td>{row.month}</td><td className="text-right tabular-nums">{money(row.dcaCzk)}</td><td className="text-right tabular-nums">{money(row.goalsCzk)}</td><td className="text-right tabular-nums">{money(row.totalCzk)}</td><td className={"text-right tabular-nums "+(row.budgetRemainingCzk!==null&&row.budgetRemainingCzk<0?"text-[var(--warning)]":"")}>{money(row.budgetRemainingCzk)}</td><td className="text-right tabular-nums">{money(result.monthlyBudgetCzk[index])}</td></tr>)}
   </tbody></table></div></>:<p role="status" className="text-xs text-[var(--warning)]">Neplatné plány nebo rozpočet. Zadej částku od 0 do 1 miliardy Kč nebo nech pole prázdné; roční změnu zadej od −50 do 100 %.</p>}
   {result&&budget.trim()!==""?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Model DCA s prioritami cílů">
     <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">Model DCA s prioritami cílů</p><p className="text-xs text-[var(--muted)]">Volitelné srovnání pořadí financování.</p></div><button type="button" className="finance-action" aria-expanded={showAllocation} onClick={()=>setShowAllocation(v=>!v)}>{showAllocation?"Skrýt model":"Zobrazit model"}</button></div>
     {allocation&&fundingComparison?<><label className="block text-xs">Pořadí financování<select value={fundingOrder} onChange={e=>setFundingOrder(e.target.value as CombinedFundingOrder)} className="finance-field mt-1 h-10 w-full"><option value="dca-first">Nejdřív DCA</option><option value="goals-first">Nejdřív životní cíle</option></select></label>
     <div className="grid gap-2 sm:grid-cols-2" aria-label="Porovnání priorit financování">
      {([["Nejdřív DCA",fundingComparison.dcaFirst],["Nejdřív životní cíle",fundingComparison.goalsFirst]] as const).map(([label,model])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-sm font-semibold">{label}</p><p className="mt-2 text-xs">Přiděleno cílům: <strong>{money(model.goalsFundedCzk)}</strong></p><p className="text-xs">Chybějící DCA: <strong>{money(model.dcaShortfallCzk)}</strong></p><p className="text-xs">Nevyužitý rozpočet: <strong>{money(model.unusedCzk)}</strong></p><p className="text-xs">Pokryté cíle: <strong>{model.coveredGoalCount}</strong></p><p className="text-xs">Nepokryté cíle s termínem v horizontu: <strong>{model.deadlineShortfallCount}</strong></p><p className="text-xs">Chybí k termínům: <strong>{money(model.deadlineShortfallCzk)}</strong></p></div>)}
     </div>
     <div className="grid gap-2 sm:grid-cols-3">
       {([["Chybějící DCA",allocation.dcaShortfallCzk],["Přiděleno cílům",allocation.goalsFundedCzk],["Nevyužitý rozpočet",allocation.unusedCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
     </div>
     {allocation.dcaShortfallMonths>0?<p role="status" className="text-xs text-[var(--warning)]">Zvolený model nepokrývá celé DCA v {allocation.dcaShortfallMonths} měsících.</p>:null}
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Měsíc</th><th className="text-right">DCA pokryto</th><th className="text-right">Chybí DCA</th><th className="text-right">Cíle</th><th className="text-right">Nevyužito</th></tr></thead><tbody>{allocation.months.map(m=><tr key={m.month}><td>{m.month}</td><td className="text-right tabular-nums">{money(m.dcaFundedCzk)}</td><td className="text-right tabular-nums">{money(m.dcaShortfallCzk)}</td><td className="text-right tabular-nums">{money(m.goalsFundedCzk)}</td><td className="text-right tabular-nums">{money(m.unusedCzk)}</td></tr>)}</tbody></table></div>
     {allocation.goals.length?<div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Cíl</th><th>Priorita</th><th className="text-right">První měsíc</th><th className="text-right">Přiděleno</th><th className="text-right">Zbývá po horizontu</th><th>Modelové pokrytí</th><th className="text-right">Chybí k termínu</th></tr></thead><tbody>{allocation.goals.map(g=><tr key={g.id}><td>{g.name}</td><td>{{high:"Vysoká",normal:"Běžná",low:"Nízká"}[g.priority]}</td><td className="text-right tabular-nums">{money(g.firstMonthCzk)}</td><td className="text-right tabular-nums">{money(g.totalAllocatedCzk)}</td><td className="text-right tabular-nums">{money(g.remainingCzk)}</td><td>{g.status==="overdue-covered"?"Po termínu, nyní pokryto":g.status==="overdue-unfunded"?"Po termínu, nepokryto":g.status==="covered"?(g.completionDate===asOf?"Již pokryto":g.completionDate):g.status==="deadline-shortfall"?"Nedosažen v termínu":"Za horizontem modelu"}</td><td className={"text-right tabular-nums "+((g.deadlineShortfallCzk??0)>0?"text-[var(--warning)]":"")}>{money(g.deadlineShortfallCzk)}</td></tr>)}</tbody></table></div>:null}
     <p className="text-xs leading-5 text-[var(--muted)]">Pouze model zvoleného pořadí financování. Mezi cíli má vyšší priorita přednost, pak termín a identita. Vklady jsou omezeny měsíční částkou a zbývající potřebou cíle; po termínu končí. Přebytek se nepřevádí. Datum pokrytí je modelový termín vkladu, u již pokrytých cílů dnešní stav. Chybějící částku k termínu vyčíslujeme pouze pro termíny od dneška do konce simulace, nikoli zpětně ani za horizontem. Uložené plány, FIRE a skutečné peníze se nemění.</p></>:null}
   </section>:null}
   {result?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Srovnání DCA a FIRE">
     <p className="text-sm font-semibold">Srovnání DCA a FIRE</p>
     {!fireLibrary?<p role="status" className="text-xs text-[var(--warning)]">Knihovna FIRE není dostupná nebo je poškozená.</p>:fireLibrary.records.length?<label className="block text-xs">FIRE scénář pro srovnání<select value={fireId} onChange={e=>setFireId(e.target.value)} className="finance-field mt-1 h-10 w-full"><option value="">Vyber uložený scénář</option>{fireLibrary.records.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>:<p className="text-xs text-[var(--muted)]">Nejprve ulož FIRE scénář v simulátoru.</p>}
     {comparison?<><div className="grid gap-2 sm:grid-cols-3">
       {([["Předpoklad vkladů FIRE",comparison.fireContributionCzk],["Plánované DCA",comparison.dcaCzk],["Chybí při stejném účelu",comparison.additionalIfSamePurposeCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
     </div>
     {comparison.rows.length?<div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[480px] text-left"><thead><tr><th>Měsíc</th><th className="text-right">FIRE</th><th className="text-right">DCA</th><th className="text-right">DCA − FIRE</th></tr></thead><tbody>{comparison.rows.map(r=><tr key={r.month}><td>{r.month}</td><td className="text-right tabular-nums">{money(r.fireContributionCzk)}</td><td className="text-right tabular-nums">{money(r.dcaCzk)}</td><td className={"text-right tabular-nums "+(r.differenceCzk<0?"text-[var(--warning)]":"")}>{money(r.differenceCzk)}</td></tr>)}</tbody></table></div>:<p className="text-xs text-[var(--muted)]">V horizontu není žádný modelový měsíc před čerpáním FIRE.</p>}
     <p className="text-xs leading-5 text-[var(--muted)]">Porovnání prvních nejvýše 12 celých měsíců s počáteční nominální měsíční částkou uloženého scénáře, relativně od dneška. Nejde o dlouhodobou FIRE simulaci ani potvrzení, že všechna DCA aktiva financují FIRE. Přebytek jednoho měsíce nevyrovnává deficit jiného. Rozpočet ani scénář se nemění.</p></>:null}
   </section>:null}
   {allocation&&fireScenario?<section aria-label="Dopad rozpočtu na FIRE" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
    <p className="text-sm font-semibold">Dopad rozpočtu na FIRE</p>
    <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={showImpact} onChange={e=>setShowImpact(e.target.checked)}/>Předpokládat, že celé plánované DCA financuje FIRE a po skončení zvoleného horizontu pokračuje původní FIRE plán.</label>
    {showImpact?(impact?<><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
     {([["Původní FIRE",impact.final.baselineRealCzk],["Plánované DCA",impact.final.plannedRealCzk],["DCA omezené rozpočtem",impact.final.fundedRealCzk],["Rozdíl způsobený rozpočtem",impact.budgetImpactRealCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
    </div>
    <p className="text-xs">Modelový věk při zahájení čerpání: {impact.final.age} let · cílový kapitál FIRE: {money(impact.fireTargetRealCzk)} · nepokryté DCA v prvních {impact.replacedMonths} měsících: {money(impact.scheduledDcaShortfallCzk)}.</p>
    <details><summary className="cursor-pointer text-sm">Roční průběh kapitálu v dnešních cenách</summary><div className="finance-scrollbar mt-2 overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Věk</th><th className="text-right">FIRE</th><th className="text-right">DCA plán</th><th className="text-right">DCA s rozpočtem</th></tr></thead><tbody>{impact.points.map(p=><tr key={p.year}><td>{p.age}</td><td className="text-right tabular-nums">{money(p.baselineRealCzk)}</td><td className="text-right tabular-nums">{money(p.plannedRealCzk)}</td><td className="text-right tabular-nums">{money(p.fundedRealCzk)}</td></tr>)}</tbody></table></div></details>
    <p className="text-xs leading-5 text-[var(--muted)]">Deterministický model s konstantním výnosem, vklady na konci měsíce a stejnou inflací. Začíná na počátku příštího celého měsíce s věkem a kapitálem ze scénáře. Životní cíle jsou oddělené spoření; výpočet používá zvolené pořadí financování. Rozpočet se promítá do zvoleného horizontu, nejdéle do zahájení čerpání. Poté se používají původní příspěvky FIRE včetně jejich původního tempa růstu. Krátkodobé srovnání DCA a FIRE výše nadále ukazuje jen prvních 12 měsíců. Nezohledňuje volatilitu, daně ani poplatky a nehodnotí pravděpodobnost úspěchu FIRE. Nic se neukládá.</p>
    <FireBudgetRisk inputs={fireScenario.inputs} months={allocation.months} replacedMonths={impact.replacedMonths}/>
    </>:<p role="status" className="text-xs text-[var(--warning)]">Model nelze vypočítat pro tento horizont nebo parametry.</p>):null}
   </section>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Model předpokládá, že DCA a spoření na cíle jsou oddělené výdaje. Pokud tentýž vklad financuje oba, nezadávej jej dvakrát. FIRE a měsíční příspěvek cílové alokace se nepřičítají; mohly by představovat stejné investice. Roční změna je hypotetická nominální změna společného rozpočtu po každých 12 celých modelových měsících. Nemění částky DCA, cílové částky ani uložené fáze; nejde o automatickou indexaci podle inflace. Horizont ani rozpočet nejsou uloženy. Nejde o kontrolu skutečné hotovosti ani o automatické přerozdělení peněz.</p>
 </div>;
}
