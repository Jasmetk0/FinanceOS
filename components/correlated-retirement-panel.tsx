"use client";
import {useMemo,useState} from "react";
import {runCorrelatedRetirement,validateCorrelatedPortfolio,type RetirementRiskInputs,type CorrelatedPortfolio,type RetirementRiskResult} from "@/lib/simulator/risk";
const ids=["ETF","Akcie","Krypto","Hotovost"];
const fmt=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const pairs=ids.flatMap((_,i)=>ids.slice(i+1).map((_,j)=>[i,i+j+1] as const));
type RawAsset={weight:string;mean:string;vol:string};
export function CorrelatedRetirementPanel({inputs,busy}:{inputs:RetirementRiskInputs;busy:boolean}){
 const [assets,setAssets]=useState<RawAsset[]>(()=>ids.map((_,i)=>({weight:i===0?"100":"0",mean:i===0?String(inputs.expectedAnnualReturnPct):"0",vol:i===0?String(inputs.annualVolatilityPct):"0"})));
 const [correlations,setCorrelations]=useState(()=>pairs.map(()=> "0"));
 const [saved,setSaved]=useState<{key:string;result:RetirementRiskResult;config:CorrelatedPortfolio;input:RetirementRiskInputs}|null>(null),[running,setRunning]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState(0);
 const key=JSON.stringify({inputs:{...inputs,expectedAnnualReturnPct:0,annualVolatilityPct:0},assets,correlations});
 const stale=saved!==null&&saved.key!==key;
 const parsed=useMemo(()=>{
   try{
     const num=(v:string)=>v.trim()?Number(v.replace(",",".")):NaN;
     const matrix:number[][]=ids.map((_,i)=>ids.map((__,j)=>i===j?1:0));
     pairs.forEach(([i,j],k)=>{matrix[i][j]=matrix[j][i]=num(correlations[k]);});
     const config={assets:assets.map((a,i)=>({id:ids[i],weightPct:num(a.weight),expectedAnnualReturnPct:num(a.mean),annualVolatilityPct:num(a.vol)})),correlation:matrix};
     validateCorrelatedPortfolio(config);
     return {config,error:""};
   }catch(e){return {config:null,error:e instanceof Error?e.message:String(e)};}
 },[assets,correlations]);
 function run(){
   if(running||busy||!parsed.config)return;
   setRunning(true);setError("");
   const snapshot={...inputs,expectedAnnualReturnPct:0,annualVolatilityPct:0},config=parsed.config,requestKey=key;
   requestAnimationFrame(()=>{try{const result=runCorrelatedRetirement(snapshot,config);setSaved({key:requestKey,result,config,input:snapshot});setSelected(snapshot.retirementAfterYears);}
     catch(e){setSaved(null);setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}});
 }
 const r=saved?.result,p=r?.points[selected];
 const max=r?Math.max(1,...r.points.map(v=>v.p90RealCzk)):1;
 const x=(i:number)=>70+i/Math.max(1,(r?.points.length??1)-1)*680;
 const y=(v:number)=>180-160*v/max;
 return <section className="finance-surface space-y-3 p-4 sm:p-5" data-correlated-retirement-panel>
   <h2 className="text-base font-semibold">Monte Carlo více tříd aktiv</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Samostatný model se zadanými váhami, očekávanými nominálními ročními výnosy, roční volatilitou logaritmických výnosů a korelacemi měsíčních logaritmických šoků. Výchozí hodnoty pouze kopírují jednosložkový model do ETF; nejde o odhad skutečného portfolia. Váhy jsou každý měsíc bez nákladů obnoveny.</p>
   <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[470px] text-left"><thead><tr><th>Třída</th><th>Váha (%)</th><th>Výnos (% p.a.)</th><th>Volatilita (% p.a.)</th></tr></thead><tbody>
     {assets.map((a,i)=><tr key={ids[i]}><th scope="row">{ids[i]}</th>{(["weight","mean","vol"] as const).map((k,j)=><td key={k}><input type="number" step=".1" aria-label={ids[i]+" "+["váha","výnos","volatilita"][j]} value={a[k]} disabled={running} onChange={e=>setAssets(old=>old.map((v,idx)=>idx===i?{...v,[k]:e.target.value}:v))} className="finance-field w-full min-w-[90px]"/></td>)}</tr>)}
   </tbody></table></div>
   <details open><summary className="cursor-pointer text-sm font-semibold">Korelace šoků (−1 až +1)</summary><div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{pairs.map(([i,j],k)=><label key={k} className="text-xs">{ids[i]} / {ids[j]}<input type="number" min="-1" max="1" step=".05" value={correlations[k]} disabled={running} onChange={e=>setCorrelations(old=>old.map((v,idx)=>idx===k?e.target.value:v))} className="finance-field mt-1 h-9 w-full"/></label>)}</div></details>
   {parsed.error?<p role="status" className="text-xs text-[var(--warning)]">{parsed.error}</p>:<p className="text-xs text-[var(--muted)]">Váhy a korelační matice jsou platné.</p>}
   <button type="button" className="finance-action finance-action-primary" disabled={busy||running||!parsed.config} onClick={run}>{running?"Počítám…":"Spustit víceaktivovou simulaci"}</button>
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {r&&saved?<div className="space-y-3">
    {stale?<p role="status" className="text-xs text-[var(--warning)]">Vstupy se změnily. Výsledky patří předchozímu běhu.</p>:null}
    <p className="text-xs text-[var(--muted)]">{r.trials} běhů · seed {saved.input.seed} · čerpání od {saved.input.currentAge+saved.input.retirementAfterYears} let · {saved.config.assets.map(a=>a.id+" "+pct(a.weightPct)).join(" · ")}</p>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{([["FIRE kapitál",pct(r.retirementGoalHitPct)],["Všechny výběry",pct(r.incomeFundedPct)],["Obě podmínky",pct(r.jointSuccessPct)],["Medián tržního drawdownu",pct(r.medianMarketMaxDrawdownPct)]] as const).map(([label,v])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="text-xl font-semibold">{v}</p></div>)}</div>
    <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)] p-3">
     <h3 className="text-sm font-semibold">Kapitál v dnešní kupní síle · P10 / medián / P90</h3>
     <svg viewBox="0 0 770 212" className="block min-w-[420px] w-full" role="img" aria-label="Rozpětí modelových hodnot víceaktivového portfolia">
       {[0,.25,.5,.75,1].map(f=><g key={f}><line x1="70" x2="750" y1={y(max*f)} y2={y(max*f)} stroke="currentColor" opacity=".12"/><text x="64" y={y(max*f)+4} fontSize="10" textAnchor="end" fill="currentColor">{(max*f/1e6).toLocaleString("cs-CZ",{maximumFractionDigits:2})} mil.</text></g>)}
       <polygon points={[...r.points.map((v,i)=>x(i)+","+y(v.p90RealCzk)),...r.points.slice().reverse().map((v,i)=>x(r.points.length-1-i)+","+y(v.p10RealCzk))].join(" ")} fill="#73c5ff" opacity=".15"/>
       <polyline points={r.points.map((v,i)=>x(i)+","+y(v.medianRealCzk)).join(" ")} stroke="#73c5ff" strokeWidth="2.5" fill="none"/>
       <line x1={x(selected)} x2={x(selected)} y1="20" y2="180" stroke="currentColor" strokeDasharray="3 4"/>
       {Array.from(new Set([0,Math.floor((r.points.length-1)/2),r.points.length-1])).map(i=><text key={i} x={x(i)} y="202" fill="currentColor" fontSize="10" textAnchor="middle">{saved.input.currentAge+i} let</text>)}
     </svg>
     <label className="block text-xs">Věk: {saved.input.currentAge+selected}<input type="range" min="0" max={r.points.length-1} step="1" value={selected} onChange={e=>setSelected(Number(e.target.value))} aria-label="Věk víceaktivové simulace" className="mt-1 w-full accent-[var(--accent)]"/></label>
     {p?<div className="grid gap-2 sm:grid-cols-3">{([["P10",p.p10RealCzk],["Medián",p.medianRealCzk],["P90",p.p90RealCzk]] as const).map(([label,v])=><div key={label}><p className="text-xs text-[var(--muted)]">{label}</p><p className="font-semibold">{fmt(v)}</p></div>)}</div>:null}
    </div>
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Model nezískává váhy ani korelace z účtů či historických cen. Stejná korelace platí po celý horizont, šoky jsou v čase nezávislé. Měsíční rebalancování je hypotetické, bez daní, poplatků a omezení likvidity. Pevné čerpání se indexuje inflací; ostatní optimalizátory nadále používají samostatný jednosložkový model. Při vysokém počtu běhů může výpočet zatížit prohlížeč.</p>
 </section>;
}
