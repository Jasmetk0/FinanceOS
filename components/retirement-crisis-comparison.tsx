"use client";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {riskWorkerCount} from "@/lib/simulator/risk-worker-client";
import {useMemo,useState} from "react";
import {type compareRetirementCrises,assembleRetirementCrises,crisisMultipliers,MAX_CRISIS_EVENTS,type RetirementRiskInputs} from "@/lib/simulator/risk";
type Result=ReturnType<typeof compareRetirementCrises>;
type RawEvent={start:string;duration:string;loss:string};
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const pp=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2,signDisplay:"exceptZero"})+" p. b.";
const raw=(start:number,duration=1,loss=40):RawEvent=>({start:String(start),duration:String(duration),loss:String(loss)});
export function RetirementCrisisComparison({inputs,busy}:{inputs:RetirementRiskInputs;busy:boolean}){
 const [events,setEvents]=useState<RawEvent[]>(()=>[raw(inputs.retirementAfterYears*12+1)]);
 const [saved,setSaved]=useState<{key:string;result:Result;input:RetirementRiskInputs;workers:number}|null>(null),[running,setRunning]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState(0);
 const months=inputs.years*12,retire=inputs.retirementAfterYears*12;
 const key=JSON.stringify({inputs,events}),stale=saved!==null&&saved.key!==key,r=saved?.result;
 const parsed=useMemo(()=>{
   try{
     if(!events.length)throw new Error("Přidej alespoň jednu krizi.");
     const num=(v:string)=>v.trim()?Number(v.replace(",",".")):NaN;
     const values=events.map(e=>({startMonth:num(e.start),durationMonths:num(e.duration),lossPct:num(e.loss)}));
     crisisMultipliers(months,values);
     return {values,error:""};
   }catch(e){return {values:null,error:e instanceof Error?e.message:String(e)};}
 },[events,months]);
 function preset(kind:"before"|"after"|"repeat"){
   if(running||busy)return;
   if(kind==="before"&&retire>0){setEvents([raw(Math.max(1,retire-5),Math.min(6,retire))]);return;}
   if(kind==="after"){const start=retire+1;setEvents([raw(start,Math.min(6,months-retire))]);return;}
   if(kind==="repeat"){
     const first=Math.max(1,Math.min(months-1,retire||1)),second=Math.min(months,first+Math.max(1,Math.floor((months-first)/2)));
     setEvents([raw(first,1,35),raw(second,1,25)]);
   }
 }
 const worker=useRiskWorker();
 async function run(){
   if(running||busy||!parsed.values)return;
   const snapshot={...inputs},schedule=parsed.values,requestKey=key;
   setRunning(true);setError("");
   try{
     const workers=riskWorkerCount(2,navigator.hardwareConcurrency);
     const [baseline,stressed]=await worker.runBatch<"crisisArm">([
       {kind:"crisisArm",args:[snapshot,[]]},
       {kind:"crisisArm",args:[snapshot,schedule]}
     ],workers);
     const result=assembleRetirementCrises(snapshot,schedule,baseline,stressed);
     setSaved({key:requestKey,result,input:snapshot,workers});setSelected(snapshot.retirementAfterYears);
   }
     catch(e){setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}
 }
 const max=r?Math.max(1,...r.baseline.points.map(p=>p.medianRealCzk),...r.stressed.points.map(p=>p.medianRealCzk)):1;
 const x=(year:number)=>70+year/Math.max(1,saved?.input.years??1)*680;
 const y=(v:number)=>180-160*v/max;
 return <section id="retirement-crises" className="finance-surface scroll-mt-24 space-y-3 p-4 sm:p-5" data-retirement-crisis-comparison>
   <h2 className="text-base font-semibold">Monte Carlo s vloženými krizemi</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Obě varianty mají stejný seed a totožné náhodné tržní výnosy. Počítají se ve dvou samostatných workerech, pokud to dovolí počet logických jader. Krizová varianta k nim přidává zadaný záporný násobek v každém běhu, před měsíčním vkladem nebo výběrem. Nejde o odhad pravděpodobnosti krize ani náhradu původního výnosu.</p>
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy||running||!Number.isInteger(retire)||retire<1||retire>=months} onClick={()=>preset("before")}>Propad před čerpáním</button><button type="button" className="finance-action" disabled={busy||running||!Number.isInteger(retire)||retire<0||retire>=months} onClick={()=>preset("after")}>Propad na začátku čerpání</button><button type="button" className="finance-action" disabled={busy||running||!Number.isInteger(months)||months<12||!Number.isInteger(retire)||retire<0||retire>=months} onClick={()=>preset("repeat")}>Dvě krize</button></div>
   <div className="space-y-2">{events.map((e,i)=><div key={i} className="grid gap-2 rounded-lg border border-[var(--border)] p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
     {([{k:"start",label:"Začátek (měsíc simulace)",min:1,max:months,step:1},{k:"duration",label:"Trvání (měsíce)",min:1,max:120,step:1},{k:"loss",label:"Dodatečná ztráta (%)",min:0,max:99.9,step:.1}] as const).map(f=><label key={f.k} className="text-xs">{f.label}<input aria-label={"Krize "+(i+1)+" "+f.label} type="number" min={f.min} max={f.max} step={f.step} value={e[f.k]} disabled={busy||running} className="finance-field mt-1 h-10 w-full" onChange={v=>setEvents(old=>old.map((a,j)=>j===i?{...a,[f.k]:v.target.value}:a))}/></label>)}
     <button type="button" className="finance-action" aria-label={"Odstranit krizi "+(i+1)} disabled={busy||running} onClick={()=>setEvents(old=>old.filter((_,j)=>j!==i))}>Odstranit</button>
   </div>)}</div>
   <button type="button" className="finance-action" disabled={busy||running||events.length>=MAX_CRISIS_EVENTS} onClick={()=>setEvents(old=>[...old,raw(Math.min(Math.max(1,months),Math.max(1,...old.map(e=>Number(e.start)+Number(e.duration)||1))))])}>Přidat krizi ({events.length}/{MAX_CRISIS_EVENTS})</button>
   <p className="text-xs text-[var(--muted)]">Čerpání začíná měsícem {retire+1} · konec horizontu měsícem {months}. Začátek 1 znamená první měsíc po dnešku.</p>
   {parsed.error?<p role="status" className="text-xs text-[var(--warning)]">{parsed.error}</p>:null}
   <button type="button" className="finance-action finance-action-primary" disabled={busy||running||!parsed.values} onClick={run}>{running?"Počítám…":"Porovnat s krizemi a bez nich"}</button>
   {running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit výpočet</button>:null}
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {r&&saved?<div className="space-y-3">
    {stale?<p role="status" className="text-xs text-[var(--warning)]">Nastavení se změnilo. Výsledky patří předchozímu běhu.</p>:null}
    <p className="text-xs text-[var(--muted)]">{saved.input.trials} běhů na variantu · seed {saved.input.seed} · {saved.workers} souběžných workerů (limit) · {r.events.map(e=>"M"+e.startMonth+"–"+(e.startMonth+e.durationMonths-1)+": −"+pct(e.lossPct)).join(" · ")}</p>
    <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Metrika</th><th className="text-right">Bez vložených krizí</th><th className="text-right">S krizemi</th><th className="text-right">Rozdíl</th></tr></thead><tbody>
      {([["FIRE kapitál",r.baseline.retirementGoalHitPct,r.stressed.retirementGoalHitPct,r.delta.capitalPp,"pct"],["Všechny výběry",r.baseline.incomeFundedPct,r.stressed.incomeFundedPct,r.delta.fundingPp,"pct"],["Obě podmínky",r.baseline.jointSuccessPct,r.stressed.jointSuccessPct,r.delta.jointPp,"pct"],["Medián konečného kapitálu",r.baseline.medianFinalRealCzk,r.stressed.medianFinalRealCzk,r.delta.medianFinalCzk,"money"],["P90 součtu neuhrazených výběrů",r.baseline.p90RealShortfallCzk,r.stressed.p90RealShortfallCzk,r.delta.p90ShortfallCzk,"money"]] as const).map(([label,a,b,d,unit])=><tr key={label}><th scope="row">{label}</th><td className="text-right">{unit==="pct"?pct(a):money(a)}</td><td className="text-right">{unit==="pct"?pct(b):money(b)}</td><td className="text-right">{unit==="pct"?pp(d):money(d)}</td></tr>)}
    </tbody></table></div>
    <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)] p-3">
     <h3 className="text-sm font-semibold">Medián kapitálu v dnešní kupní síle</h3>
     <svg viewBox="0 0 770 212" className="block min-w-[420px] w-full" role="img" aria-label="Mediány bez vložených krizí a s nimi">
       {[0,.25,.5,.75,1].map(f=><g key={f}><line x1="70" x2="750" y1={y(max*f)} y2={y(max*f)} stroke="currentColor" opacity=".12"/><text x="64" y={y(max*f)+4} fontSize="10" textAnchor="end" fill="currentColor">{(max*f/1e6).toLocaleString("cs-CZ",{maximumFractionDigits:2})} mil.</text></g>)}
       {r.events.map(e=><rect key={e.startMonth} x={x((e.startMonth-1)/12)} y="20" width={x((e.startMonth+e.durationMonths-1)/12)-x((e.startMonth-1)/12)} height="160" fill="#f4c47c" opacity=".2"/>)}
       <line x1={x(saved.input.retirementAfterYears)} x2={x(saved.input.retirementAfterYears)} y1="20" y2="180" stroke="currentColor" opacity=".4" strokeDasharray="5 5"/>
       {([["baseline","#73c5ff"],["stressed","#f4c47c"]] as const).map(([k,c])=><g key={k}><polyline points={r[k].points.map(p=>x(p.year)+","+y(p.medianRealCzk)).join(" ")} stroke={c} strokeWidth="2.5" fill="none"/><circle cx={x(selected)} cy={y(r[k].points[selected].medianRealCzk)} r="4" fill={c}/></g>)}
       <line x1={x(selected)} x2={x(selected)} y1="20" y2="180" stroke="currentColor" strokeDasharray="3 4"/>
       {Array.from(new Set([0,Math.floor(saved.input.years/2),saved.input.years])).map(i=><text key={i} x={x(i)} y="202" fontSize="10" textAnchor="middle" fill="currentColor">{saved.input.currentAge+i} let</text>)}
     </svg>
     <p className="text-xs text-[var(--muted)]"><span className="text-[#73c5ff]">━━</span> Bez vložených krizí · <span className="text-[#f4c47c]">━━</span> S krizemi · stínované intervaly = dodatečný šok</p>
     <label className="block text-xs mt-2">Věk: {saved.input.currentAge+selected}<input type="range" min="0" max={saved.input.years} step="1" value={selected} onChange={e=>setSelected(Number(e.target.value))} aria-label="Věk krizového porovnání" className="mt-1 w-full accent-[var(--accent)]"/></label>
     <div className="grid gap-2 sm:grid-cols-2">{(["baseline","stressed"] as const).map(k=><div key={k}><p className="text-xs text-[var(--muted)]">{k==="baseline"?"Bez vložených krizí":"S krizemi"}</p><p className="font-semibold">{money(r[k].points[selected].medianRealCzk)}</p><p className="text-xs">Výběry do tohoto věku: {pct(r[k].points[selected].fundedThroughYearPct)}</p></div>)}</div>
    </div>
    <p className="text-xs text-[var(--muted)]">Součin dodatečných tržních násobků: {pct(r.relativeMarketFactor*100)} původní tržní úrovně. Není to propad hodnoty účtu s peněžními toky.</p>
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Modeluje se podmíněný stres, nikoli pravděpodobnost výskytu krize. Zadaná ztráta je dodatečná proti stejnému náhodnému trhu, takže skutečný průběh může během krize i růst. Žádné automatické zotavení, proměnlivá inflace, daně, poplatky ani změna investičního plánu. Používá jednosložkový model; obě simulace běží mimo hlavní vlákno a lze je zrušit.</p>
 </section>;
}
