"use client";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {useState} from "react";
import {solveRiskWithdrawal,type ContributionSuccess,type RetirementRiskInputs} from "@/lib/simulator/risk";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const labels:Record<ContributionSuccess,string>={capital:"Pouze FIRE kapitál",funding:"Všechny výběry",joint:"FIRE kapitál i všechny výběry"};
type Result=ReturnType<typeof solveRiskWithdrawal>;
export function WithdrawalRiskSolver({inputs,busy,onApply}:{inputs:RetirementRiskInputs;busy:boolean;onApply:(value:number)=>void}){
 const [criterion,setCriterion]=useState<ContributionSuccess>("joint"),[target,setTarget]=useState("90"),[cap,setCap]=useState("100000");
 const [saved,setSaved]=useState<{key:string;result:Result}|null>(null),[running,setRunning]=useState(false),[error,setError]=useState("");
 const key=JSON.stringify({...inputs,retirementIncomeMonthlyRealCzk:0,target,cap,criterion});
 const stale=saved!==null&&saved.key!==key,r=saved?.result;
 const worker=useRiskWorker();
 async function run(){
   if(running||busy)return;
   setRunning(true);setError("");
   const snapshot={...inputs,retirementIncomeMonthlyRealCzk:0},requestKey=key,p=target.trim()?Number(target):NaN,max=cap.trim()?Number(cap):NaN,mode=criterion;
   try{setSaved({key:requestKey,result:await worker.run<"withdrawal">({kind:"withdrawal",args:[snapshot,p,mode,max]})});}
     catch(e){setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}
 }
 return <section className="finance-surface space-y-3 p-4 sm:p-5" data-withdrawal-risk-solver>
   <h2 className="text-base font-semibold">Maximální modelové měsíční čerpání</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Hledá nejvyšší měsíční výběr v dnešní kupní síle po 100 Kč při pevném začátku čerpání a konečném věku. Výběry se v modelu indexují o inflaci; ostatní předpoklady zůstávají stejné.</p>
   <div className="grid gap-2 sm:grid-cols-3">
     <label className="text-xs">Kritérium<select aria-label="Kritérium maximálního čerpání" value={criterion} disabled={running} onChange={e=>setCriterion(e.target.value as ContributionSuccess)} className="finance-field mt-1 h-10 w-full">{Object.entries(labels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
     <label className="text-xs">Požadovaná úspěšnost (%)<input type="number" min=".01" max="100" step="1" value={target} disabled={running} onChange={e=>setTarget(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
     <label className="text-xs">Strop výběru (dnešní Kč)<input type="number" min="0" max="1000000000" step="100" value={cap} disabled={running} onChange={e=>setCap(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
   </div>
   <button type="button" className="finance-action finance-action-primary" disabled={busy||running} onClick={run}>{running?"Počítám…":"Najít maximální čerpání"}</button>
   {running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit výpočet</button>:null}
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {r?<div className="space-y-3 rounded-xl border border-[var(--border)] p-3">
     {stale?<p role="status" className="text-xs text-[var(--warning)]">Vstupy se změnily. Výsledek patří předchozímu zadání.</p>:null}
     <p className="text-xs text-[var(--muted)]">{labels[r.criterion]} · cíl {pct(r.targetPct)} · {r.trials} běhů · seed {r.seed}</p>
     <div className="grid gap-2 sm:grid-cols-3">
       <div><p className="text-xs text-[var(--muted)]">{r.capped?"Nejméně tolik · dosažen strop":"Maximální výběr v rozsahu"}</p><p className="text-xl font-semibold">{money(r.monthlyRealCzk)} / měs.</p></div>
       <div><p className="text-xs text-[var(--muted)]">Úspěšnost při této částce</p><p className="text-xl font-semibold">{pct(r.successPct)}</p></div>
       <div><p className="text-xs text-[var(--muted)]">Úspěšnost při výběru o 100 Kč vyšším</p><p className="text-xl font-semibold">{r.nextPct===null?"Mimo rozsah":pct(r.nextPct)}</p></div>
     </div>
     {r.capped?<p className="text-xs text-[var(--warning)]">Strop {money(r.maxCzk)} stále vyhovuje. Skutečné maximum na vzorku může být vyšší; pro další hledání zvyš strop.</p>:null}
     {r.monthlyRealCzk===0&&!r.capped?<p className="text-xs text-[var(--warning)]">Žádný kladný výběr v kroku 100 Kč nedosahuje požadované úspěšnosti.</p>:null}
     {r.criterion==="capital"?<p className="text-xs text-[var(--warning)]">Toto kritérium netestuje schopnost hradit všechny výběry.</p>:null}
     <p className="text-xs text-[var(--muted)]">Úspěšných {r.successCount}/{r.trials} · potřeba {r.requiredTrials} · úspěšnost při stropu {pct(r.successAtCapPct)}.</p>
     <button type="button" className="finance-action" disabled={stale||running||busy} onClick={()=>onApply(r.monthlyRealCzk)}>Použít částku v simulátoru</button>
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Výsledek je maximum na daném náhodném vzorku a mřížce, ne bezpečná výběrová míra ani záruka budoucích příjmů. Nezohledňuje daně, poplatky ani proměnlivou inflaci. Při vysokém počtu běhů výpočet využívá samostatný worker; lze jej zrušit.</p>
 </section>;
}
