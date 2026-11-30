"use client";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {riskWorkerCount} from "@/lib/simulator/risk-worker-client";
import {useMemo,useState,useSyncExternalStore} from "react";
import {addFireScenario,renameFireScenario,removeFireScenario,parseFireLibrary,readFireLibrary,serverFireLibrary,subscribeFireLibrary,saveFireLibrary,FIRE_LIBRARY_LIMIT} from "@/lib/simulator/fire-scenario-library";
import {type compareFireScenarios,alignFireScenarios,assembleFireComparison,validateFireScenario,FIRE_COMPARISON_LIMIT,type FireScenario} from "@/lib/simulator/fire-scenario-comparison";
import type {RetirementRiskInputs} from "@/lib/simulator/risk";
const colors=["#73c5ff","#7be6bc","#f4c47c","#b7a6ff"];
const fmt=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const pp=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2,signDisplay:"exceptZero"})+" p. b.";
type Result=ReturnType<typeof compareFireScenarios>;
export function FireScenarioComparison({inputs,busy,onLoad}:{inputs:RetirementRiskInputs;busy:boolean;onLoad:(inputs:RetirementRiskInputs)=>void}){
 const [selectedIds,setSelectedIds]=useState<string[]>([]),[name,setName]=useState(""),[running,setRunning]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState<{key:string;result:Result;workers:number}|null>(null),[year,setYear]=useState(0);
 const raw=useSyncExternalStore(subscribeFireLibrary,readFireLibrary,serverFireLibrary);
 const parsed=useMemo(()=>{try{return {library:parseFireLibrary(raw),error:""};}catch{return {library:null,error:"Knihovna není dostupná nebo má neplatný formát. Uložená data zůstala beze změny."};}},[raw]);
 const records=parsed.library?.records??[];
 const scenarios=selectedIds.flatMap(id=>{const s=records.find(r=>r.id===id);return s?[s]:[];}).slice(0,FIRE_COMPARISON_LIMIT);
 const [editId,setEditId]=useState<string|null>(null),[editName,setEditName]=useState("");
 const locked=busy||running||!parsed.library;
 const basis={currentAge:inputs.currentAge,years:inputs.years,trials:inputs.trials,seed:inputs.seed};
 const key=JSON.stringify({basis,scenarios}),stale=saved!==null&&saved.key!==key,r=saved?.result;
 function add(){
   if(locked||!parsed.library||records.length>=FIRE_LIBRARY_LIMIT)return;
   try{const id=crypto.randomUUID(),s={id,name:name.trim()||"Varianta "+(records.length+1),inputs:{...inputs}};validateFireScenario(s);
     saveFireLibrary(raw,addFireScenario(parsed.library,s));
     if(scenarios.length<FIRE_COMPARISON_LIMIT)setSelectedIds([...scenarios.map(v=>v.id),id]);
     setName("");setError("");
   }catch(e){setError(e instanceof Error?e.message:String(e));}
 }
 function toggle(id:string){
   if(locked)return;
   const ids=scenarios.map(s=>s.id);
   if(ids.includes(id))setSelectedIds(ids.filter(v=>v!==id));
   else if(ids.length<FIRE_COMPARISON_LIMIT)setSelectedIds([...ids,id]);
 }
 function rename(id:string){
   if(locked||!parsed.library)return;
   try{saveFireLibrary(raw,renameFireScenario(parsed.library,id,editName));setEditId(null);setError("");}
   catch(e){setError(e instanceof Error?e.message:String(e));}
 }
 function remove(id:string){
   if(locked||!parsed.library||!window.confirm("Trvale odstranit uložený FIRE scénář?"))return;
   try{saveFireLibrary(raw,removeFireScenario(parsed.library,id));setSelectedIds(old=>old.filter(v=>v!==id));if(editId===id)setEditId(null);setError("");}
   catch(e){setError(e instanceof Error?e.message:String(e));}
 }
 function load(s:FireScenario){
   if(locked||!window.confirm("Načíst všechny parametry scénáře do hlavního Monte Carlo simulátoru?"))return;
   onLoad({...s.inputs});setError("");
 }
 const worker=useRiskWorker();
 async function run(){
   if(locked||scenarios.length<2)return;
   setRunning(true);setError("");const snapshot=scenarios.map(s=>({...s,inputs:{...s.inputs}})),b={...basis},requestKey=key;
   try{
     const aligned=alignFireScenarios(snapshot,b);
     const workers=riskWorkerCount(aligned.length,navigator.hardwareConcurrency);
     const results=await worker.runBatch<"monteCarlo">(aligned.map(s=>({kind:"monteCarlo",args:[s.inputs]})),workers);
     const result=assembleFireComparison(aligned,b,results);
     setSaved({key:requestKey,result,workers});setYear(b.years);
   }
     catch(e){setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}
 }
 const max=r?Math.max(1,...r.rows.flatMap(s=>s.result.points.map(p=>p.medianRealCzk))):1;
 const x=(i:number)=>70+i/Math.max(1,r?.basis.years??1)*680;
 const y=(v:number)=>180-160*v/max;
 return <section className="finance-surface space-y-3 p-4 sm:p-5" data-fire-scenario-comparison>
   <h2 className="text-base font-semibold">Porovnání FIRE scénářů</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Ulož aktuální nastavení horního simulátoru jako variantu, uprav jeho parametry a přidej další. Porovnání používá jednosložkový lognormální model a společné standardizované náhodné šoky. Samostatné scénáře se počítají paralelně až ve čtyřech workerech podle dostupných logických jader. Rozdílný výnos či volatilita mění jejich dopad. Pojmenované varianty se ukládají lokálně v tomto prohlížeči; výsledky výpočtů ani výběr pro porovnání se neukládají.</p>
   <div className="flex flex-wrap items-end gap-2"><label className="text-xs flex-1">Název varianty<input maxLength={60} value={name} disabled={running} onChange={e=>setName(e.target.value)} className="finance-field mt-1 h-10 w-full" placeholder="Např. vyšší pravidelné vklady"/></label><button type="button" className="finance-action" disabled={locked||records.length>=FIRE_LIBRARY_LIMIT} onClick={add}>Uložit aktuální variantu ({records.length}/{FIRE_LIBRARY_LIMIT})</button></div>
   {parsed.error?<p role="alert" className="text-xs text-[var(--warning)]">{parsed.error}</p>:null}
   {records.length?<div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
     <p className="p-3 text-xs text-[var(--muted)]">Knihovna · pro porovnání vybráno {scenarios.length}/{FIRE_COMPARISON_LIMIT}. Pořadí výběru určuje referenci.</p>
     {records.map(s=>{const checked=scenarios.some(v=>v.id===s.id);return <div key={s.id} className="flex flex-wrap items-center gap-2 p-3">
       <label className="flex flex-1 items-center gap-2 text-sm"><input type="checkbox" checked={checked} disabled={locked||(!checked&&scenarios.length>=FIRE_COMPARISON_LIMIT)} onChange={()=>toggle(s.id)}/><span>{s.name}</span></label>
       <span className="text-xs text-[var(--muted)]">{s.inputs.currentAge+s.inputs.retirementAfterYears} let · {fmt(s.inputs.monthlyContributionCzk)}/měs.</span>
       <button type="button" className="finance-action" disabled={locked} onClick={()=>load(s)}>Načíst</button>
       <button type="button" className="finance-action" disabled={locked} onClick={()=>{setEditId(s.id);setEditName(s.name);}}>Přejmenovat</button>
       <button type="button" className="finance-action" disabled={locked} onClick={()=>remove(s.id)}>Smazat</button>
       {editId===s.id?<div className="flex w-full flex-wrap gap-2"><input aria-label="Nový název scénáře" maxLength={60} value={editName} disabled={locked} onChange={e=>setEditName(e.target.value)} className="finance-field flex-1"/><button type="button" className="finance-action" disabled={locked||!editName.trim()} onClick={()=>rename(s.id)}>Uložit název</button><button type="button" className="finance-action" onClick={()=>setEditId(null)}>Zrušit</button></div>:null}
     </div>;})}
   </div>:null}
   {scenarios.length?<div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[690px] text-left"><thead><tr><th>Varianta</th><th>Počáteční kapitál</th><th>Vklad/měs.</th><th>Čerpání za</th><th>Čerpání/měs.</th><th>Výnos / vol.</th><th>Inflace</th><th>Růst vkladů / FIRE míra</th><th>Akce</th></tr></thead><tbody>
     {scenarios.map((s,i)=><tr key={s.id}><th scope="row">{s.name}{i===0?<span className="block text-xs font-normal text-[var(--muted)]">Referenční</span>:null}</th><td>{fmt(s.inputs.initialCzk)}</td><td>{fmt(s.inputs.monthlyContributionCzk)}</td><td>{s.inputs.retirementAfterYears} let</td><td>{fmt(s.inputs.retirementIncomeMonthlyRealCzk)}</td><td>{pct(s.inputs.expectedAnnualReturnPct)} / {pct(s.inputs.annualVolatilityPct)}</td><td>{pct(s.inputs.annualInflationPct)}</td><td>{pct(s.inputs.annualContributionIncreasePct)} / {pct(s.inputs.goalWithdrawalRatePct)}</td><td><button type="button" className="finance-action" disabled={running} aria-label={"Odstranit variantu "+s.name} onClick={()=>toggle(s.id)}>Odebrat z porovnání</button></td></tr>)}
   </tbody></table></div>:null}
   <p className="text-xs text-[var(--muted)]">Společný rámec z horního simulátoru: věk {basis.currentAge}–{basis.currentAge+basis.years} let · {basis.trials} běhů · seed {basis.seed}. Dříve uložený počet let do čerpání zůstává stejný; pokud je mimo nový horizont, výpočet se zastaví. Rozdílné cíle a inflace nejsou totožné ekonomické podmínky.</p>
   <button type="button" className="finance-action finance-action-primary" disabled={locked||scenarios.length<2} onClick={run}>{running?"Počítám…":"Porovnat FIRE scénáře"}</button>
   {running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit výpočet</button>:null}
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {r?<div className="space-y-3">
    {stale?<p role="status" className="text-xs text-[var(--warning)]">Scénáře nebo společný rámec se změnily. Níže jsou předchozí výsledky.</p>:null}
    <p className="text-xs text-[var(--muted)]">Výpočet: věk {r.basis.currentAge}–{r.basis.currentAge+r.basis.years} · {r.basis.trials} běhů · seed {r.basis.seed} · reference {r.rows[0].name} · {saved?.workers} souběžných workerů (limit).</p>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{r.rows.map((s,i)=><div key={s.id} className="rounded-xl border border-[var(--border)] p-3 space-y-2">
      <h3 className="text-sm font-semibold" style={{color:colors[i]}}>{s.name}</h3>
      <p className="text-xs text-[var(--muted)]">Obě podmínky ve stejném běhu</p><p className="text-xl font-semibold">{pct(s.result.jointSuccessPct)} <span className="text-xs">{i?pp(s.delta.jointPp):""}</span></p>
      <dl className="space-y-1 text-xs">{([["FIRE kapitál",pct(s.result.retirementGoalHitPct)+(i?" ("+pp(s.delta.capitalPp)+")":"")],["Všechny výběry",pct(s.result.incomeFundedPct)+(i?" ("+pp(s.delta.fundingPp)+")":"")],["Cílový kapitál",fmt(s.result.retirementGoalRealCzk)],["Čerpání od",String(s.inputs.currentAge+s.inputs.retirementAfterYears)+" let"],["Měsíční příjmový cíl",fmt(s.inputs.retirementIncomeMonthlyRealCzk)],["Medián konečného kapitálu",fmt(s.result.medianFinalRealCzk)],["P10 konečného kapitálu",fmt(s.result.p10FinalRealCzk)],["P90 nedostatku výběrů",fmt(s.result.p90RealShortfallCzk)]] as const).map(([label,v])=><div key={label} className="flex justify-between gap-2"><dt className="text-[var(--muted)]">{label}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>
    </div>)}</div>
    <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)] p-3">
      <h3 className="text-sm font-semibold">Medián kapitálu v dnešní kupní síle</h3>
      <svg viewBox="0 0 770 212" className="block min-w-[420px] w-full" role="img" aria-label="Porovnání mediánů kapitálu scénářů">
      {[0,.25,.5,.75,1].map(f=><g key={f}><line x1="70" x2="750" y1={y(max*f)} y2={y(max*f)} stroke="currentColor" opacity=".12"/><text x="64" y={y(max*f)+4} fontSize="10" textAnchor="end" fill="currentColor">{(max*f/1e6).toLocaleString("cs-CZ",{maximumFractionDigits:2})} mil.</text></g>)}
      {r.rows.map((s,i)=><g key={s.id}><polyline points={s.result.points.map(p=>x(p.year)+","+y(p.medianRealCzk)).join(" ")} stroke={colors[i]} strokeWidth="2.5" fill="none"/><circle cx={x(year)} cy={y(s.result.points[year].medianRealCzk)} r="4" fill={colors[i]}/></g>)}
      <line x1={x(year)} x2={x(year)} y1="20" y2="180" stroke="currentColor" strokeDasharray="3 4"/>
      {Array.from(new Set([0,Math.floor(r.basis.years/2),r.basis.years])).map(i=><text key={i} x={x(i)} y="202" fill="currentColor" fontSize="10" textAnchor="middle">{r.basis.currentAge+i} let</text>)}
      </svg>
      <label className="block text-xs">Věk: {r.basis.currentAge+year}<input aria-label="Věk porovnání FIRE scénářů" type="range" min="0" max={r.basis.years} step="1" value={year} onChange={e=>setYear(Number(e.target.value))} className="mt-1 w-full accent-[var(--accent)]"/></label>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{r.rows.map((s,i)=>{const p=s.result.points[year];return <div key={s.id}><p className="text-xs" style={{color:colors[i]}}>{s.name}</p><p className="font-semibold">{fmt(p.medianRealCzk)}</p><p className="text-xs text-[var(--muted)]">P10–P90: {fmt(p.p10RealCzk)} – {fmt(p.p90RealCzk)}</p><p className="text-xs text-[var(--muted)]">Dosavadní výběry: {pct(p.fundedThroughYearPct)}</p></div>;})}</div>
    </div>
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Rozdíly v procentních bodech jsou popisné, ne test statistické významnosti. Úspěšnost před začátkem výběrů je 100 %, protože žádné nejsou požadovány. Knihovna používá localStorage; vymazání dat webu nebo změna adresy aplikace ji může odstranit. Není zatím součástí databázové zálohy. Změny v jiných kartách se načítají, souběžné zápisy však nejsou atomické. Žádné skutečné obchody ani automatické přepsání plánu. Korelovaný model a bootstrap zůstávají samostatné. Při vysokém počtu běhů porovnání běží mimo hlavní vlákno a lze jej zrušit.</p>
 </section>;
}
