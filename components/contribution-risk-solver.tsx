"use client";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {useState} from "react";
import {solveRiskContribution,type ContributionSuccess,type RetirementRiskInputs} from "@/lib/simulator/risk";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
type Result=ReturnType<typeof solveRiskContribution>;
const labels:Record<ContributionSuccess,string>={capital:"FIRE kapitál při zahájení čerpání",funding:"Všechny výběry do konce horizontu",joint:"Obě podmínky ve stejném běhu"};
export function ContributionRiskSolver({inputs,busy,onApply}:{inputs:RetirementRiskInputs;busy:boolean;onApply:(value:number)=>void}){
 const [criterion,setCriterion]=useState<ContributionSuccess>("joint"),[target,setTarget]=useState("90"),[cap,setCap]=useState("100000");
 const [running,setRunning]=useState(false),[error,setError]=useState("");
 const [saved,setSaved]=useState<{key:string;result:Result}|null>(null);
 // Monthly contribution is the unknown, so edits to it do not invalidate the solution.
 const key=JSON.stringify({...inputs,monthlyContributionCzk:0,target,cap,criterion});
 const stale=saved!==null&&saved.key!==key;
 const result=saved?.result;
 const worker=useRiskWorker();
 async function run(){
   if(running||busy)return;
   setRunning(true);setError("");
   const snapshot={...inputs},requestKey=key,p=target.trim()?Number(target):NaN,max=cap.trim()?Number(cap):NaN,mode=criterion;
   try{setSaved({key:requestKey,result:await worker.run<"contribution">({kind:"contribution",args:[snapshot,p,mode,max]})});}
     catch(e){setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}
 }
 return <section className="finance-surface space-y-3 p-4 sm:p-5" data-contribution-risk-solver>
   <h2 className="text-base font-semibold">Potřebný měsíční vklad podle modelové úspěšnosti</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Hledá nejnižší počáteční měsíční vklad v krocích po 100 Kč na stejném náhodném vzorku, se zachováním všech ostatních parametrů. Roční navyšování vkladů zůstává stejné.</p>
   <div className="grid gap-2 sm:grid-cols-3">
     <label className="text-xs">Kritérium<select aria-label="Kritérium úspěchu FIRE" className="finance-field mt-1 h-10 w-full" value={criterion} disabled={running} onChange={e=>setCriterion(e.target.value as ContributionSuccess)}>{Object.entries(labels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
     <label className="text-xs">Požadovaná úspěšnost (%)<input type="number" min=".01" max="100" step="1" className="finance-field mt-1 h-10 w-full" value={target} disabled={running} onChange={e=>setTarget(e.target.value)}/></label>
     <label className="text-xs">Maximální zkoušený vklad (Kč)<input type="number" min="0" max="1000000000" step="100" className="finance-field mt-1 h-10 w-full" value={cap} disabled={running} onChange={e=>setCap(e.target.value)}/></label>
   </div>
   <button type="button" className="finance-action finance-action-primary" disabled={busy||running} onClick={run}>{running?"Počítám…":"Najít potřebný vklad"}</button>
   {running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit výpočet</button>:null}
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {result?<div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
     {stale?<p role="status" className="text-xs text-[var(--warning)]">Parametry se změnily. Výsledek patří předchozímu zadání.</p>:null}
     <p className="text-xs text-[var(--muted)]">{labels[result.criterion]} · cíl {pct(result.targetPct)} · {result.trials} běhů · seed {result.seed}</p>
     <div className="grid gap-2 sm:grid-cols-3">
       <div><p className="text-xs text-[var(--muted)]">Potřebný počáteční vklad</p><p className="text-xl font-semibold">{result.monthlyCzk===null?"V rozsahu nedosažitelné":money(result.monthlyCzk)}</p></div>
       <div><p className="text-xs text-[var(--muted)]">{result.monthlyCzk===null?"Úspěšnost při stropu":"Úspěšnost při nalezeném vkladu"}</p><p className="text-xl font-semibold">{pct(result.successPct)}</p></div>
       <div><p className="text-xs text-[var(--muted)]">Úspěšnost při vkladu o 100 Kč méně</p><p className="text-xl font-semibold">{result.previousPct===null?"—":pct(result.previousPct)}</p></div>
     </div>
     {result.monthlyCzk!==null?<button type="button" className="finance-action" disabled={stale||running||busy} onClick={()=>onApply(result.monthlyCzk!)}>Použít v simulátoru</button>:null}
     <p className="text-xs text-[var(--muted)]">Počet úspěšných běhů: {result.successCount} / {result.trials}. Požadováno alespoň {result.requiredTrials}. Strop {money(result.maxCzk)}. Výsledek nic automaticky neukládá ani neinvestuje.</p>
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Jde o minimum na zvoleném vzorku a mřížce, ne garantovaný potřebný vklad. Změna seedu, počtu běhů nebo předpokladů může změnit výsledek; zejména 100% úspěšnost vzorku není jistota. Výpočet probíhá lokálně a při maximálním horizontu a počtu běhů výpočet běží mimo hlavní vlákno a lze jej zrušit.</p>
 </section>;
}
