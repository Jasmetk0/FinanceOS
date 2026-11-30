"use client";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {useState} from "react";
import {compareWithdrawalStrategies,type RetirementRiskInputs,type WithdrawalStrategy} from "@/lib/simulator/risk";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const names:Record<WithdrawalStrategy,string>={fixed:"Pevné čerpání",percentage:"Procento kapitálu",bounded:"Procento s hranicemi"};
const colors:Record<WithdrawalStrategy,string>={fixed:"#73c5ff",percentage:"#7be6bc",bounded:"#f4c47c"};
type Result=ReturnType<typeof compareWithdrawalStrategies>;
export function WithdrawalStrategyComparison({inputs,busy}:{inputs:RetirementRiskInputs;busy:boolean}){
 const [rate,setRate]=useState("4"),[floor,setFloor]=useState("25000"),[ceiling,setCeiling]=useState("75000");
 const [saved,setSaved]=useState<{key:string;result:Result}|null>(null),[running,setRunning]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState(0);
 const key=JSON.stringify({inputs,rate,floor,ceiling}),stale=saved!==null&&saved.key!==key,r=saved?.result;
 const worker=useRiskWorker();
 async function run(){
   if(running||busy)return;
   setRunning(true);setError("");
   const snapshot={...inputs},requestKey=key;
   const parse=(v:string)=>v.trim()?Number(v):NaN;
   const config={annualBalanceRatePct:parse(rate),floorRealCzk:parse(floor),ceilingRealCzk:parse(ceiling)};
   try{setSaved({key:requestKey,result:await worker.run<"strategies">({kind:"strategies",args:[snapshot,config]})});setSelected(0);}
     catch(e){setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}
 }
 const max=r?Math.max(1,r.targetRealCzk,...r.strategies.flatMap(s=>s.years.map(y=>y.medianMonthlyRealCzk))):1;
 const count=r?.strategies[0].years.length??1;
 const x=(i:number)=>70+i/Math.max(1,count-1)*690;
 const y=(v:number)=>180-160*(v/max);
 return <section className="finance-surface space-y-3 p-4 sm:p-5" data-withdrawal-strategy-comparison>
   <h2 className="text-base font-semibold">Porovnání strategií čerpání</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Stejné tržní průběhy a vklady pro všechny varianty. Pevná částka se indexuje inflací; procentní strategie žádá každý měsíc 1/12 roční sazby z hodnoty po zhodnocení; pružná varianta omezuje tento požadavek minimem a maximem v dnešních Kč. Výplata nikdy nepřevýší dostupný kapitál.</p>
   <div className="grid gap-2 sm:grid-cols-3">
    <label className="text-xs">Roční sazba z aktuálního kapitálu (%)<input type="number" min="0" max="100" step=".1" className="finance-field mt-1 h-10 w-full" value={rate} disabled={running} onChange={e=>setRate(e.target.value)}/></label>
    <label className="text-xs">Minimum (dnešní Kč/měs.)<input type="number" min="0" max="1000000000" step="100" className="finance-field mt-1 h-10 w-full" value={floor} disabled={running} onChange={e=>setFloor(e.target.value)}/></label>
    <label className="text-xs">Maximum (dnešní Kč/měs.)<input type="number" min="0" max="1000000000" step="100" className="finance-field mt-1 h-10 w-full" value={ceiling} disabled={running} onChange={e=>setCeiling(e.target.value)}/></label>
   </div>
   <button type="button" className="finance-action finance-action-primary" disabled={busy||running} onClick={run}>{running?"Počítám…":"Porovnat strategie"}</button>
   {running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit výpočet</button>:null}
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {r?<div className="space-y-3">
    {stale?<p role="status" className="text-xs text-[var(--warning)]">Vstupy se změnily. Výsledky patří předchozímu zadání.</p>:null}
    <p className="text-xs text-[var(--muted)]">Společný cíl {money(r.targetRealCzk)}/měs. · minimum {money(r.config.floorRealCzk)} · maximum {money(r.config.ceilingRealCzk)} · sazba {pct(r.config.annualBalanceRatePct)} · {r.retirementAge}–{r.terminalAge} let · {r.trials} běhů · seed {r.seed}</p>
    <div className="grid gap-2 xl:grid-cols-3">{r.strategies.map(s=><div key={s.id} className="space-y-2 rounded-xl border border-[var(--border)] p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><span className="h-2 w-2 rounded-full" style={{backgroundColor:colors[s.id]}}/>{names[s.id]}</h3>
      <p className="text-xs text-[var(--muted)]">Medián průměrného skutečného příjmu</p><p className="text-xl font-semibold">{money(s.medianMonthlyRealCzk)}/měs.</p>
      <dl className="space-y-1 text-xs">{([["Cíl splněn každý měsíc",pct(s.fullTargetPct)],["Minimum splněno každý měsíc",pct(s.fullFloorPct)],["Podíl měsíců s plným cílem",pct(s.targetMonthsPct)],["P10 průměrného příjmu",money(s.p10MonthlyRealCzk)],["Nulový zůstatek alespoň jednou",pct(s.everEmptyPct)],["Medián konečného kapitálu",money(s.medianFinalRealCzk)],["P90 součtu nedostatků vůči cíli",money(s.p90TargetGapRealCzk)]] as const).map(([label,v])=><div key={label} className="flex justify-between gap-2"><dt className="text-[var(--muted)]">{label}</dt><dd className="text-right font-medium tabular-nums">{v}</dd></div>)}</dl>
    </div>)}</div>
    <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)] p-3">
      <h3 className="text-sm font-semibold">Medián skutečného měsíčního příjmu podle věku</h3>
      <svg viewBox="0 0 780 218" className="block min-w-[420px] w-full" role="img" aria-label="Medián měsíčního příjmu tří strategií a společný cíl">
        {[0,.25,.5,.75,1].map(p=><g key={p}><line x1="70" x2="760" y1={y(max*p)} y2={y(max*p)} stroke="currentColor" opacity=".12"/><text x="64" y={y(max*p)+4} textAnchor="end" fill="currentColor" fontSize="10">{(max*p/1000).toLocaleString("cs-CZ",{maximumFractionDigits:1})} tis.</text></g>)}
        <line x1="70" x2="760" y1={y(r.targetRealCzk)} y2={y(r.targetRealCzk)} stroke="currentColor" opacity=".65" strokeDasharray="5 5"/>
        {r.strategies.map(s=><g key={s.id}><polyline points={s.years.map((p,i)=>x(i)+","+y(p.medianMonthlyRealCzk)).join(" ")} fill="none" stroke={colors[s.id]} strokeWidth="2.5"/><circle cx={x(selected)} cy={y(s.years[selected].medianMonthlyRealCzk)} r="4" fill={colors[s.id]}/></g>)}
        <line x1={x(selected)} x2={x(selected)} y1="20" y2="180" stroke="currentColor" strokeDasharray="3 4"/>
        {Array.from(new Set([0,Math.floor((count-1)/2),count-1])).map(i=><text key={i} x={x(i)} y="202" fill="currentColor" fontSize="10" textAnchor="middle">{r.retirementAge+i+1} let</text>)}
      </svg>
      <label className="block text-xs">Věk na konci roku čerpání: {r.retirementAge+selected+1}<input type="range" min="0" max={count-1} step="1" value={selected} onChange={e=>setSelected(Number(e.target.value))} aria-label="Rok porovnání strategií" className="mt-1 w-full accent-[var(--accent)]"/></label>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">{r.strategies.map(s=>{const p=s.years[selected];return <div key={s.id}><p className="text-xs" style={{color:colors[s.id]}}>{names[s.id]}</p><p className="font-semibold">{money(p.medianMonthlyRealCzk)}</p><p className="text-xs text-[var(--muted)]">P10–P90: {money(p.p10MonthlyRealCzk)} – {money(p.p90MonthlyRealCzk)}</p></div>;})}</div>
    </div>
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Příjem je skutečně vyplacená částka v dnešní kupní síle. Nedostatek se počítá vůči stejnému pevnému cíli, i pokud strategie sama požaduje méně; vyšší výplata v jiném měsíci ho nevyrovnává. Minimum není zaručený příjem. P10 průměrného příjmu je percentil průměrů jednotlivých běhů, ne minimum měsíční výplaty. Roční sazba je jednoduchá měsíční kvóta, nikoli pevná roční výběrová míra. Model neobsahuje daně, poplatky ani pravděpodobnost mimo zadané předpoklady.</p>
 </section>;
}
