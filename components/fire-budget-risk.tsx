"use client";
import {useState} from "react";
import {FireBudgetChart} from "@/components/fire-budget-chart";
import {summarizeFireBudgetRisk} from "@/lib/simulator/fire-budget-risk-summary";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {riskWorkerCount} from "@/lib/simulator/risk-worker-client";
import type {RetirementRiskInputs,RetirementRiskResult} from "@/lib/simulator/risk";

type Props={inputs:RetirementRiskInputs;months:readonly {dcaPlannedCzk:number;dcaFundedCzk:number}[];replacedMonths:number};
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const signedMoney=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0,signDisplay:"exceptZero"})+" Kč";
const pp=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2,signDisplay:"exceptZero"})+" p. b.";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function FireBudgetRisk({inputs,months,replacedMonths}:Props){
 const worker=useRiskWorker();
 const [running,setRunning]=useState(false),[error,setError]=useState("");
 const [saved,setSaved]=useState<{key:string;results:RetirementRiskResult[];age:number;currentAge:number;trials:number;seed:number;replacement:number}|null>(null);
 const planned=months.slice(0,replacedMonths).map(m=>m.dcaPlannedCzk);
 const funded=months.slice(0,replacedMonths).map(m=>m.dcaFundedCzk);
 const key=JSON.stringify({inputs,planned,funded,replacedMonths});
 const stale=saved!==null&&saved.key!==key;
 const summary=saved&&!stale?summarizeFireBudgetRisk(saved.results,saved.age):null;
 async function run(){
   if(running)return;
   setRunning(true);setError("");setSaved(null);
   const snapshot={...inputs},requestKey=key;
   try{
     const results=await worker.runBatch<"scheduledMonteCarlo">([[],planned,funded].map(values=>({kind:"scheduledMonteCarlo",args:[snapshot,values]})),riskWorkerCount(3,navigator.hardwareConcurrency));
     setSaved({key:requestKey,results,age:snapshot.retirementAfterYears,currentAge:snapshot.currentAge,trials:snapshot.trials,seed:snapshot.seed,replacement:replacedMonths});
   }catch(e){setError(e instanceof Error?e.message:"Výpočet se nezdařil.");}
   finally{setRunning(false);}
 }
 return <section aria-label="Monte Carlo dopad rozpočtu" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="text-sm font-semibold">Monte Carlo dopad rozpočtu</h3>
   <p className="text-xs leading-5 text-[var(--muted)]">Stejné náhodné tržní průběhy a stejné ekonomické parametry ve třech variantách. V prvních {replacedMonths} měsících se příspěvky původního FIRE plánu nahradí DCA nebo DCA pokrytým rozpočtem. Po skončení období se obnoví původní plán. Zadané životní cíle jsou oddělené spoření. Výpočet se spouští pouze na vyžádání, lokálně mimo hlavní vlákno.</p>
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={running} onClick={run}>{running?"Počítám…":"Spustit Monte Carlo rozpočtu"}</button>{running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit Monte Carlo rozpočtu</button>:null}</div>
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {stale?<p role="status" className="text-xs text-[var(--warning)]">Vstupy se změnily. Spusť nový výpočet; předchozí výsledky nejsou zobrazeny.</p>:null}
   {saved&&summary?<><p role="status" className="text-xs">Výpočet dokončen · {saved.trials} běhů na variantu · seed {saved.seed} · {saved.replacement} nahrazených měsíců.</p>
   <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[640px] text-left"><thead><tr><th>Varianta</th><th>FIRE kapitál</th><th>Všechny výběry</th><th>Obě podmínky</th><th>Medián při čerpání</th></tr></thead><tbody>{saved.results.map((r,i)=><tr key={i}><th scope="row">{["Původní FIRE","Plánované DCA","DCA s rozpočtem"][i]}</th><td>{pct(r.retirementGoalHitPct)}</td><td>{pct(r.incomeFundedPct)}</td><td>{pct(r.jointSuccessPct)}</td><td>{money(r.points[saved.age].medianRealCzk)}</td></tr>)}</tbody></table></div>
   <div className="grid gap-2 sm:grid-cols-2" aria-label="Rozdíly Monte Carlo proti plánovanému DCA">
     <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Dopad rozpočtu na obě podmínky FIRE</p><p className="text-xl font-semibold">{pp(summary.fundedVsPlanned.jointPp)}</p></div>
     <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Rozdíl mediánů při zahájení čerpání</p><p className="text-xl font-semibold">{signedMoney(summary.fundedVsPlanned.medianCzk)}</p></div>
   </div>
   <div className="finance-scrollbar overflow-x-auto"><table aria-label="Rozsah kapitálu při zahájení čerpání" className="finance-data-table w-full min-w-[640px] text-left"><thead><tr><th>Varianta</th><th>P10 kapitálu</th><th>Medián kapitálu</th><th>P90 kapitálu</th><th>Medián na konci simulace</th><th>P90 nedostatku výběrů</th></tr></thead><tbody>{summary.rows.map(r=><tr key={r.label}><th scope="row">{r.label}</th><td>{money(r.p10Czk)}</td><td>{money(r.medianCzk)}</td><td>{money(r.p90Czk)}</td><td>{money(r.finalMedianCzk)}</td><td>{money(r.p90ShortfallCzk)}</td></tr>)}</tbody></table></div>
   <div className="finance-scrollbar overflow-x-auto"><table aria-label="Rozdíly scénářů FIRE" className="finance-data-table w-full min-w-[640px] text-left"><thead><tr><th>Srovnání</th><th>FIRE kapitál</th><th>Všechny výběry</th><th>Obě podmínky</th><th>Medián při čerpání</th></tr></thead><tbody>{([["Plánované DCA − FIRE",summary.plannedVsBaseline],["DCA s rozpočtem − FIRE",summary.fundedVsBaseline],["DCA s rozpočtem − plánované DCA",summary.fundedVsPlanned]] as const).map(([label,d])=><tr key={label}><th scope="row">{label}</th><td>{pp(d.capitalPp)}</td><td>{pp(d.fundingPp)}</td><td>{pp(d.jointPp)}</td><td>{signedMoney(d.medianCzk)}</td></tr>)}</tbody></table></div>
   <FireBudgetChart key={saved.key} results={saved.results} currentAge={saved.currentAge} retirementYear={saved.age}/>
   <p className="text-xs leading-5 text-[var(--muted)]">P10 a P90 jsou percentily simulovaného kapitálu, nikoli garantované hranice. Rozdíly mediánů a procentních bodů jsou popisná srovnání souhrnů, nikoli percentily rozdílů jednotlivých běhů ani intervaly spolehlivosti.</p>
</>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Jde o podmíněné výsledky modelu, nikoli garantované pravděpodobnosti. Nezohledňuje daně, poplatky ani změny budoucí strategie. Výsledky a volby se neukládají.</p>
 </section>;
}
