"use client";
import {useState} from "react";
import {calculateSavingsGoal} from "@/lib/shared/savings-goal";

const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const numeric=(s:string)=>s.trim()===""?NaN:Number(s.replace(",","."));
export function SavingsGoalPreview({asOf}:{asOf:string}){
 const [target,setTarget]=useState("");
 const [reserved,setReserved]=useState("0");
 const [monthly,setMonthly]=useState("0");
 const [deadline,setDeadline]=useState(String(Math.min(2200,Number(asOf.slice(0,4))+1))+"-12-31");
 const result=calculateSavingsGoal({asOf,deadline,targetCzk:numeric(target),reservedCzk:numeric(reserved),monthlyCzk:numeric(monthly)});
 return <div className="space-y-4" data-savings-goal-preview>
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
   <p className="text-xs leading-5 text-[var(--muted)]">Nominální model bez úroku, inflace a výnosu. První vklad je první den následujícího měsíce, poslední nejpozději v termínu cíle. Výsledek je pouze náhled; neukládá se a neprovádí převody.</p>
 </div>;
}
