"use client";
import {useState} from "react";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {riskWorkerCount} from "@/lib/simulator/risk-worker-client";
import type {RetirementRiskInputs,RetirementRiskResult} from "@/lib/simulator/risk";

type Props={inputs:RetirementRiskInputs;months:readonly {dcaPlannedCzk:number;dcaFundedCzk:number}[];replacedMonths:number};
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function FireBudgetRisk({inputs,months,replacedMonths}:Props){
 const worker=useRiskWorker();
 const [running,setRunning]=useState(false),[error,setError]=useState("");
 const [saved,setSaved]=useState<{key:string;results:RetirementRiskResult[];age:number;trials:number;seed:number;replacement:number}|null>(null);
 const planned=months.slice(0,replacedMonths).map(m=>m.dcaPlannedCzk);
 const funded=months.slice(0,replacedMonths).map(m=>m.dcaFundedCzk);
 const key=JSON.stringify({inputs,planned,funded,replacedMonths});
 const stale=saved!==null&&saved.key!==key;
 async function run(){
   if(running)return;
   setRunning(true);setError("");setSaved(null);
   const snapshot={...inputs},requestKey=key;
   try{
     const results=await worker.runBatch<"scheduledMonteCarlo">([[],planned,funded].map(values=>({kind:"scheduledMonteCarlo",args:[snapshot,values]})),riskWorkerCount(3,navigator.hardwareConcurrency));
     setSaved({key:requestKey,results,age:snapshot.retirementAfterYears,trials:snapshot.trials,seed:snapshot.seed,replacement:replacedMonths});
   }catch(e){setError(e instanceof Error?e.message:"Výpočet se nezdařil.");}
   finally{setRunning(false);}
 }
 return <section aria-label="Monte Carlo dopad rozpočtu" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="text-sm font-semibold">Monte Carlo dopad rozpočtu</h3>
   <p className="text-xs leading-5 text-[var(--muted)]">Stejné náhodné tržní průběhy a stejné ekonomické parametry ve třech variantách. V prvních {replacedMonths} měsících se příspěvky původního FIRE plánu nahradí DCA nebo DCA pokrytým rozpočtem. Po skončení období se obnoví původní plán. Zadané životní cíle jsou oddělené spoření. Výpočet se spouští pouze na vyžádání, lokálně mimo hlavní vlákno.</p>
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={running} onClick={run}>{running?"Počítám…":"Spustit Monte Carlo rozpočtu"}</button>{running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit Monte Carlo rozpočtu</button>:null}</div>
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {stale?<p role="status" className="text-xs text-[var(--warning)]">Vstupy se změnily. Spusť nový výpočet; předchozí výsledky nejsou zobrazeny.</p>:null}
   {saved&&!stale?<><p role="status" className="text-xs">Výpočet dokončen · {saved.trials} běhů na variantu · seed {saved.seed} · {saved.replacement} nahrazených měsíců.</p>
   <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[640px] text-left"><thead><tr><th>Varianta</th><th>FIRE kapitál</th><th>Všechny výběry</th><th>Obě podmínky</th><th>Medián při čerpání</th></tr></thead><tbody>{saved.results.map((r,i)=><tr key={i}><th scope="row">{["Původní FIRE","Plánované DCA","DCA s rozpočtem"][i]}</th><td>{pct(r.retirementGoalHitPct)}</td><td>{pct(r.incomeFundedPct)}</td><td>{pct(r.jointSuccessPct)}</td><td>{money(r.points[saved.age].medianRealCzk)}</td></tr>)}</tbody></table></div></>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Jde o podmíněné výsledky modelu, nikoli garantované pravděpodobnosti. Nezohledňuje daně, poplatky ani změny budoucí strategie. Výsledky a volby se neukládají.</p>
 </section>;
}
