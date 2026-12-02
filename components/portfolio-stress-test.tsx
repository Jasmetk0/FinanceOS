"use client";
import {useMemo,useState} from "react";
import {STRESS_CLASSES,STRESS_PRESETS,stressPortfolio,type StressHolding,type StressClass,type StressShocks} from "@/lib/shared/portfolio-stress";
const names:Record<StressClass,string>={etf:"ETF",stock:"Akcie",crypto:"Krypto",p2p:"P2P",cash:"Hotovost",other:"Ostatní"};
const colors:Record<StressClass,string>={etf:"#73c5ff",stock:"#7be6bc",crypto:"#f4c47c",p2p:"#b7a6ff",cash:"#7e9eb6",other:"#e99ab3"};
const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const initial=()=>Object.fromEntries(STRESS_CLASSES.map(k=>[k,"0"])) as Record<StressClass,string>;
export function PortfolioStressTest({rows}:{rows:StressHolding[]}){
 const [raw,setRaw]=useState(initial),[preset,setPreset]=useState("neutral"),[masked,setMasked]=useState(false);
 const state=useMemo(()=>{
   try{
     const shocks=Object.fromEntries(STRESS_CLASSES.map(k=>[k,raw[k].trim()?Number(raw[k].replace(",",".")):NaN])) as StressShocks;
     return {data:stressPortfolio(rows,shocks),error:""};
   }catch(e){return {data:null,error:e instanceof Error?e.message:String(e)};}
 },[rows,raw]);
 const d=state.data;
 const fmt=(n:number|null)=>masked?"••••":money(n),weight=(n:number|null)=>masked?"••••":pct(n);
 return <div data-portfolio-stress-test className="space-y-4">
   <p className="text-xs leading-5 text-[var(--muted)]">Scénáře jsou vlastní hypotetické okamžité změny hodnot v CZK, nikoli historické krize nebo predikce. Používají stejný rozsah evidovaných aktiv jako investiční plán, bez potřeby uložených cílových vah.</p>
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" aria-pressed={masked} onClick={()=>setMasked(v=>!v)}>{masked?"Zobrazit hodnoty":"Skrýt hodnoty"}</button>
     {!masked?STRESS_PRESETS.map(p=><button key={p.id} type="button" className={"finance-action "+(preset===p.id?"finance-action-primary":"")} aria-pressed={preset===p.id} onClick={()=>{setRaw(Object.fromEntries(STRESS_CLASSES.map(k=>[k,String(p.shocks[k])])) as Record<StressClass,string>);setPreset(p.id);}}>{p.label}</button>):null}
   </div>
   {!masked?<div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{STRESS_CLASSES.map(k=><label key={k} className="rounded-lg border border-[var(--border)] p-3 text-xs"><span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{backgroundColor:colors[k]}}/>{names[k]} · šok (%)</span><input type="number" min="-100" max="1000" step="1" value={raw[k]} aria-label={"Šok "+names[k]+" v procentech"} onChange={e=>{setRaw(v=>({...v,[k]:e.target.value}));setPreset("custom");}} className="finance-field mt-2 h-9 w-full"/></label>)}</div>:null}
   {!d?<p role="status" className="text-xs text-[var(--warning)]">{state.error}</p>:<>
     <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
       {([["Před šokem",fmt(d.initialCzk)],["Po šoku",fmt(d.afterCzk)],["Čistá změna",fmt(d.changeCzk)+" · "+weight(d.changePct)],["Růst potřebný k návratu",d.recoveryPct===null?(masked?"••••":"—"):weight(d.recoveryPct)]] as const).map(([label,v])=><div key={label} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{v}</p></div>)}
     </div>
     {!masked&&d.initialCzk>0&&d.afterCzk===0?<p className="text-xs text-[var(--warning)]">Při úplné ztrátě nelze původní hodnoty dosáhnout procentním růstem z nulového kapitálu.</p>:null}
     {!masked?<div className="space-y-2">{([{label:"Před šokem",key:"beforePct"},{label:"Po šoku",key:"afterPct"}] as const).map(g=><div key={g.key}><p className="mb-1 text-xs">{g.label}</p><div className="flex h-3 overflow-hidden rounded-full bg-white/10">{d.rows.map(r=><span key={r.assetClass} style={{width:(r[g.key]??0)+"%",backgroundColor:colors[r.assetClass as StressClass]}} title={names[r.assetClass as StressClass]+": "+pct(r[g.key])}/>)}</div></div>)}</div>:null}
     <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[790px] text-left"><thead><tr>{["Třída","Šok","Před","Po","Změna Kč","Příspěvek k výnosu (p. b.)","Váha po šoku"].map((x,i)=><th key={x} className={i?"text-right":""}>{x}</th>)}</tr></thead><tbody>
       {d.rows.map(r=><tr key={r.assetClass}><th scope="row">{names[r.assetClass as StressClass]}</th><td className="text-right">{weight(r.shockPct)}</td><td className="text-right">{fmt(r.currentValueCzk)}</td><td className="text-right">{fmt(r.afterCzk)}</td><td className="text-right">{fmt(r.changeCzk)}</td><td className="text-right">{masked?"••••":r.contributionPp===null?"—":r.contributionPp.toLocaleString("cs-CZ",{maximumFractionDigits:2})}</td><td className="text-right">{weight(r.afterPct)}</td></tr>)}
     </tbody></table></div>
     <p className="text-xs text-[var(--muted)]">Hrubé ztráty {fmt(d.grossLossCzk)} · hrubé zisky {fmt(d.grossGainCzk)} · jejich rozdíl je čistá změna.</p>
   </>}
   <p className="text-xs leading-5 text-[var(--muted)]">Žádné změny databáze nebo obchodní pokyny. Šoky už zahrnují případný měnový efekt; FX se znovu nepřičítá. ETF se nerozkládají na podkladové akcie, aby se jejich hodnota nezdvojila. Bez vkladů, výběrů, likvidace, úroků, daní, likvidity, časového průběhu a pravděpodobnosti. P2P šok je hypotetické snížení hodnoty, nikoli model defaultů. Záporná třída aktiv výpočet blokuje. Rozsah vychází z evidované alokace plánu, nikoli nezávislého auditu úplnosti účtů.</p>
 </div>;
}
