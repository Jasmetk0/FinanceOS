"use client";
import {useRiskWorker} from "@/lib/simulator/use-risk-worker";
import {useMemo,useState} from "react";
import {CALIBRATION_SESSION_KEY,parseCalibrationTransfer,type CalibrationTransfer} from "@/lib/shared/calibration-transfer";
import {historicalBlockStarts,validateCorrelatedPortfolio,type RetirementRiskInputs,type CorrelatedPortfolio,type RetirementRiskResult} from "@/lib/simulator/risk";
const manualIds=["ETF","Akcie","Krypto","Hotovost"];
const fmt=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const assetPairs=(ids:string[])=>ids.flatMap((_,i)=>ids.slice(i+1).map((_,j)=>[i,i+j+1] as const));
type RawAsset={weight:string;mean:string;vol:string};
export function CorrelatedRetirementPanel({inputs,busy}:{inputs:RetirementRiskInputs;busy:boolean}){
 const [provenance,setProvenance]=useState<CalibrationTransfer|null>(null),[importError,setImportError]=useState("");
 const [method,setMethod]=useState<"lognormal"|"bootstrap">("lognormal"),[block,setBlock]=useState("3");
 const ids=useMemo(()=>provenance?provenance.sources.map(s=>s.id):manualIds,[provenance]);
 const names=provenance?provenance.sources.map(s=>s.name):manualIds;
 const pairs=useMemo(()=>assetPairs(ids),[ids]);
 const [assets,setAssets]=useState<RawAsset[]>(()=>manualIds.map((_,i)=>({weight:i===0?"100":"0",mean:i===0?String(inputs.expectedAnnualReturnPct):"0",vol:i===0?String(inputs.annualVolatilityPct):"0"})));
 const [correlations,setCorrelations]=useState(()=>assetPairs(manualIds).map(()=> "0"));
 const [saved,setSaved]=useState<{key:string;result:RetirementRiskResult;config:CorrelatedPortfolio;input:RetirementRiskInputs;provenance:CalibrationTransfer|null;method:"lognormal"|"bootstrap";blockMonths?:number;eligibleBlocks?:number}|null>(null),[running,setRunning]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState(0);
 const key=JSON.stringify({inputs:{...inputs,expectedAnnualReturnPct:0,annualVolatilityPct:0},assets,correlations,provenance,method,block});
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
 },[assets,correlations,ids,pairs]);
 function importCalibration(){
   if(running||busy)return;
   try{const raw=window.sessionStorage.getItem(CALIBRATION_SESSION_KEY);if(!raw)throw new Error("V této kartě není připravená kalibrace. Nejprve ji připrav na stránce indexů v Kč.");
     const next=parseCalibrationTransfer(raw);
     if(!window.confirm("Nahradit nastavení tohoto víceaktivového modelu historickou kalibrací? Investiční plán zůstane beze změny."))return;
     setMethod("lognormal");setProvenance(next);setAssets(next.config.assets.map(a=>({weight:String(a.weightPct),mean:String(a.expectedAnnualReturnPct),vol:String(a.annualVolatilityPct)})));
     setCorrelations(assetPairs(next.sources.map(s=>s.id)).map(([i,j])=>String(next.config.correlation[i][j])));setImportError("");
   }catch(e){setImportError(e instanceof Error?e.message:String(e));}
 }
 function resetManual(){if(running||busy)return;setMethod("lognormal");setProvenance(null);setAssets(manualIds.map((_,i)=>({weight:i===0?"100":"0",mean:i===0?String(inputs.expectedAnnualReturnPct):"0",vol:i===0?String(inputs.annualVolatilityPct):"0"})));setCorrelations(assetPairs(manualIds).map(()=>"0"));setImportError("");}
 const bootstrap=useMemo(()=>{
   if(method!=="bootstrap"||!provenance?.sample)return {eligible:0,error:""};
   try{return {eligible:historicalBlockStarts(provenance.sample,provenance.sources.length,Number(block)).length,error:""};}
   catch(e){return {eligible:0,error:e instanceof Error?e.message:String(e)};}
 },[method,provenance,block]);
 const edited=provenance!==null&&(assets.some((a,i)=>Number(a.mean)!==provenance.config.assets[i].expectedAnnualReturnPct||Number(a.vol)!==provenance.config.assets[i].annualVolatilityPct)||pairs.some(([i,j],k)=>Number(correlations[k])!==provenance.config.correlation[i][j]));
 const worker=useRiskWorker();
 async function run(){
   if(running||busy||!parsed.config||(method==="bootstrap"&&(!provenance?.sample||!bootstrap.eligible)))return;
   setRunning(true);setError("");
   const snapshot={...inputs,expectedAnnualReturnPct:0,annualVolatilityPct:0},config=parsed.config,requestKey=key;
   try{const result=method==="bootstrap"&&provenance?.sample?await worker.run<"bootstrap">({kind:"bootstrap",args:[snapshot,provenance.sample,config.assets.map(a=>a.weightPct),Number(block)]}):await worker.run<"correlated">({kind:"correlated",args:[snapshot,config]});setSaved({key:requestKey,result,config,input:snapshot,provenance,method,...(method==="bootstrap"?{blockMonths:Number(block),eligibleBlocks:bootstrap.eligible}:{})});setSelected(snapshot.retirementAfterYears);}
     catch(e){setError(e instanceof Error?e.message:String(e));}
     finally{setRunning(false);}
 }
 const r=saved?.result,p=r?.points[selected];
 const max=r?Math.max(1,...r.points.map(v=>v.p90RealCzk)):1;
 const x=(i:number)=>70+i/Math.max(1,(r?.points.length??1)-1)*680;
 const y=(v:number)=>180-160*v/max;
 return <section id="correlated-retirement" className="finance-surface scroll-mt-24 space-y-3 p-4 sm:p-5" data-correlated-retirement-panel>
   <h2 className="text-base font-semibold">Monte Carlo více tříd aktiv</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Samostatný model se zadanými váhami, očekávanými nominálními ročními výnosy, roční volatilitou logaritmických výnosů a korelacemi měsíčních logaritmických šoků. Výchozí hodnoty pouze kopírují jednosložkový model do ETF; nejde o odhad skutečného portfolia. Váhy jsou každý měsíc bez nákladů obnoveny.</p>
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy||running} onClick={importCalibration}>Načíst připravenou kalibraci v CZK</button>{provenance?<button type="button" className="finance-action" disabled={busy||running} onClick={resetManual}>Obnovit ruční model</button>:null}</div>
   {importError?<p role="alert" className="text-xs text-[var(--warning)]">{importError}</p>:null}
   {provenance?<div className="rounded-lg border border-[var(--border)] p-3 text-xs space-y-1">
     <p className="font-semibold">Historická výchozí kalibrace · CZK · {provenance.count} intervalů · {provenance.start} – {provenance.end}</p>
     <p className="text-[var(--muted)]">{edited?"Výnosy, volatility nebo korelace byly ručně upravené.":"Původní historické parametry zachovány."} Váhy jsou samostatná modelová volba. Vynechané měsíce: {provenance.skippedGaps}.</p>
     {provenance.sources.map(s=><p key={s.id} className="text-[var(--muted)]">{s.name} · {s.basis} · {s.source} · {s.lastUpdated??"bez data aktualizace"}{s.warning?" · "+s.warning:""}</p>)}
   </div>:null}
   {provenance?.sample?<div className="rounded-lg border border-[var(--border)] p-3 space-y-2">
     <label className="text-xs">Model výnosů<select aria-label="Model víceaktivových výnosů" value={method} disabled={running} onChange={e=>setMethod(e.target.value as "lognormal"|"bootstrap")} className="finance-field ml-2"><option value="lognormal">Lognormální Monte Carlo</option><option value="bootstrap">Historický blokový bootstrap</option></select></label>
     {method==="bootstrap"?<><label className="block text-xs">Délka souvislého bloku (měsíce)<input type="number" min="1" max="12" step="1" value={block} disabled={running} onChange={e=>setBlock(e.target.value)} className="finance-field ml-2 w-24"/></label>
       <p className="text-xs text-[var(--muted)]">{provenance.sample.length} historických měsíců · {bootstrap.eligible} přípustných začátků bloků. Výnosy, volatility a korelace níže se při bootstrapu nepoužívají; používají se společné historické výnosy a aktuální modelové váhy.</p>
       {bootstrap.error?<p role="status" className="text-xs text-[var(--warning)]">{bootstrap.error}</p>:null}</>:null}
   </div>:provenance?<p className="text-xs text-[var(--muted)]">Starší kalibrační balíček neobsahuje měsíční vzorek. Pro bootstrap připrav novou kalibraci.</p>:null}
   <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[470px] text-left"><thead><tr><th>Třída</th><th>Váha (%)</th><th>Výnos (% p.a.)</th><th>Volatilita (% p.a.)</th></tr></thead><tbody>
     {assets.map((a,i)=><tr key={ids[i]}><th scope="row">{names[i]}</th>{(["weight","mean","vol"] as const).map((k,j)=><td key={k}><input type="number" step=".1" aria-label={names[i]+" "+["váha","výnos","volatilita"][j]} value={a[k]} disabled={running||(method==="bootstrap"&&k!=="weight")} onChange={e=>setAssets(old=>old.map((v,idx)=>idx===i?{...v,[k]:e.target.value}:v))} className="finance-field w-full min-w-[90px]"/></td>)}</tr>)}
   </tbody></table></div>
   <details open><summary className="cursor-pointer text-sm font-semibold">Korelace šoků (−1 až +1)</summary><div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{pairs.map(([i,j],k)=><label key={k} className="text-xs">{names[i]} / {names[j]}<input type="number" min="-1" max="1" step=".05" value={correlations[k]} disabled={running||method==="bootstrap"} onChange={e=>setCorrelations(old=>old.map((v,idx)=>idx===k?e.target.value:v))} className="finance-field mt-1 h-9 w-full"/></label>)}</div></details>
   {parsed.error?<p role="status" className="text-xs text-[var(--warning)]">{parsed.error}</p>:<p className="text-xs text-[var(--muted)]">Váhy a korelační matice jsou platné.</p>}
   <button type="button" className="finance-action finance-action-primary" disabled={busy||running||!parsed.config||(method==="bootstrap"&&!bootstrap.eligible)} onClick={run}>{running?"Počítám…":"Spustit víceaktivovou simulaci"}</button>
   {running?<button type="button" className="finance-action" onClick={()=>worker.cancel()}>Zrušit výpočet</button>:null}
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {r&&saved?<div className="space-y-3">
    {stale?<p role="status" className="text-xs text-[var(--warning)]">Vstupy se změnily. Výsledky patří předchozímu běhu.</p>:null}
    <p className="text-xs text-[var(--muted)]">{saved.method==="bootstrap"?"Historický bootstrap · "+saved.blockMonths+" měsíců/blok · "+saved.eligibleBlocks+" přípustných začátků · ":"Lognormální model · "}{r.trials} běhů · seed {saved.input.seed} · čerpání od {saved.input.currentAge+saved.input.retirementAfterYears} let · {saved.config.assets.map((a,i)=>(saved.provenance?.sources[i]?.name??a.id)+" "+pct(a.weightPct)).join(" · ")}</p>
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
   <p className="text-xs leading-5 text-[var(--muted)]">Model nezískává váhy z účtů. Historické parametry lze načíst pouze výslovně z připraveného korunového balíčku; nejsou prognózou. Stejná korelace platí po celý horizont, šoky jsou v čase nezávislé. Měsíční rebalancování je hypotetické, bez daní, poplatků a omezení likvidity. Pevné čerpání se indexuje inflací; ostatní optimalizátory nadále používají samostatný jednosložkový model. Bootstrap vybírá s opakováním souvislé historické bloky, zachovává společné měsíční pohyby aktiv, nepřeklenuje mezery a na hranici bloků náhodně spojuje různá období. Omezený vzorek neobsahuje všechny možné budoucí krize. Při vysokém počtu běhů výpočet běží mimo hlavní vlákno a lze jej zrušit.</p>
 </section>;
}
