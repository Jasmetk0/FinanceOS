"use client";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {useState} from "react";
import {solveRiskRetirementAge,type ContributionSuccess,type RetirementRiskInputs} from "@/lib/simulator/risk";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const labels:Record<ContributionSuccess,string>={capital:"FIRE kapitál",funding:"Všechny výběry",joint:"Obě podmínky"};
type Result=ReturnType<typeof solveRiskRetirementAge>;
export function RetirementAgeSolver({inputs,busy,onApply}:{inputs:RetirementRiskInputs;busy:boolean;onApply:(year:number)=>void}){
 const [criterion,setCriterion]=useState<ContributionSuccess>("joint"),[target,setTarget]=useState("90");
 const [saved,setSaved]=useState<{key:string;result:Result}|null>(null),[running,setRunning]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState(0);
 // Retirement start is the unknown, not part of result identity.
 const key=JSON.stringify({...inputs,retirementAfterYears:0,target,criterion});
 const stale=saved!==null&&saved.key!==key;
 const r=saved?.result,point=r?.rows[selected];
 const worker=useRiskWorker();
 async function run(){
   if(running||busy)return;
   setRunning(true);setError("");
   const snapshot={...inputs},requestKey=key,p=target.trim()?Number(target):NaN,mode=criterion;
   try{const result=await worker.run<"age">({kind:"age",args:[snapshot,p,mode]});setSaved({key:requestKey,result});setSelected(result.first?.year??result.best.year);}
     catch(e){setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}
 }
 return <section className="finance-surface space-y-3 p-4 sm:p-5" data-retirement-age-solver>
   <h2 className="text-base font-semibold">Nejdřívější věk finanční nezávislosti</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Při stejných vkladech, výnosech, inflaci a konečném věku porovnává všechny celé roky zahájení čerpání. Každý scénář má alespoň jeden rok výběrů. Pozdější zahájení znamená kratší dobu čerpání, nikoliv posun konce simulace.</p>
   <div className="grid gap-2 sm:grid-cols-2">
     <label className="text-xs">Kritérium<select aria-label="Kritérium věku FIRE" value={criterion} disabled={running} onChange={e=>setCriterion(e.target.value as ContributionSuccess)} className="finance-field mt-1 h-10 w-full">{Object.entries(labels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
     <label className="text-xs">Požadovaná úspěšnost (%)<input type="number" min=".01" max="100" step="1" value={target} disabled={running} onChange={e=>setTarget(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
   </div>
   <button type="button" className="finance-action finance-action-primary" disabled={busy||running} onClick={run}>{running?"Počítám…":"Najít nejdřívější věk"}</button>
   {running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit výpočet</button>:null}
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {r?<div className="space-y-3 rounded-xl border border-[var(--border)] p-3">
     {stale?<p role="status" className="text-xs text-[var(--warning)]">Vstupy se změnily. Výsledek patří předchozímu zadání.</p>:null}
     <p className="text-xs text-[var(--muted)]">{labels[r.criterion]} · cíl {pct(r.targetPct)} · {r.trials} běhů · seed {r.seed} · konečný věk {r.terminalAge} let</p>
     <div className="grid gap-2 sm:grid-cols-3">
       <div><p className="text-xs text-[var(--muted)]">Nejdřívější vyhovující věk</p><p className="text-xl font-semibold">{r.first?r.first.age+" let":"V horizontu nedosažitelné"}</p></div>
       <div><p className="text-xs text-[var(--muted)]">Úspěšnost při tomto věku</p><p className="text-xl font-semibold">{r.first?pct(r.first.successPct):"—"}</p></div>
       <div><p className="text-xs text-[var(--muted)]">Nejvyšší úspěšnost v horizontu</p><p className="text-xl font-semibold">{pct(r.best.successPct)} · {r.best.age} let</p></div>
     </div>
     <div className="relative flex h-28 items-end gap-px" aria-hidden="true">
       {r.rows.map(p=><button type="button" key={p.year} tabIndex={-1} onClick={()=>setSelected(p.year)} title={p.age+" let: "+pct(p.successPct)} className="relative h-full flex-1 bg-white/[.04]"><span className={"absolute inset-x-0 bottom-0 "+(p.qualifies?"bg-[var(--accent)]":"bg-amber-400/60")} style={{height:p.successPct+"%",opacity:selected===p.year?1:.6}}/></button>)}
       <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[var(--foreground)]" style={{bottom:r.targetPct+"%"}}/>
     </div>
     <label className="block text-xs">Zkoumaný věk: {point?.age??"—"} let<input type="range" min="0" max={r.rows.length-1} step="1" value={selected} onChange={e=>setSelected(Number(e.target.value))} aria-label="Věk pro detail finanční nezávislosti" className="mt-1 w-full accent-[var(--accent)]"/></label>
     {point?<><div className="grid gap-2 sm:grid-cols-3">{([["Kapitál",point.capitalPct],["Čerpání",point.fundingPct],["Obojí",point.jointPct]] as const).map(([label,v])=><div key={label}><p className="text-xs text-[var(--muted)]">{label}</p><p className="font-semibold tabular-nums">{pct(v)}</p></div>)}</div>
       <p className="text-xs text-[var(--muted)]">Doba čerpání {point.withdrawalYears} let · úspěšných {point.successCount}/{r.trials} (potřeba {r.requiredTrials}).</p>
       <button type="button" className="finance-action" disabled={stale||running||busy} onClick={()=>onApply(point.year)}>Použít zkoumaný věk v simulátoru</button></>:null}
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Nejčasnější vyhovující celý rok je minimum pouze v daném modelu a vzorku. Kapitálový a společný výsledek nemusejí být monotónní, proto se vyhodnocuje každý rok. Model nepředpovídá skutečnou pravděpodobnost a neobsahuje daně, poplatky nebo proměnlivou inflaci. Při vysokém počtu běhů výpočet běží mimo hlavní vlákno a lze jej zrušit.</p>
 </section>;
}
