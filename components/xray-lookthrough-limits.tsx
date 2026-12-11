"use client";

import {useMemo,useState,useSyncExternalStore} from "react";
import type {XRayConcentrationSummary} from "@/lib/xray/concentration";
import {evaluateLookthroughLimits,parseLookthroughLimits,readLookthroughLimits,serverLookthroughLimits,subscribeLookthroughLimits,saveLookthroughLimits,retryLookthroughLimits} from "@/lib/xray/lookthrough-limits";

const pct=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";

export function XRayLookthroughLimits({summary}:{summary:XRayConcentrationSummary}){
  const raw=useSyncExternalStore(subscribeLookthroughLimits,readLookthroughLimits,serverLookthroughLimits);
  const stored=useMemo(()=>{
   try{return {limits:parseLookthroughLimits(raw),error:""};}
   catch(error){return {limits:[],error:error instanceof Error?error.message:String(error)};}
 },[raw]);
 const limits=stored.limits;
  const data=useMemo(()=>{
    try{return {result:evaluateLookthroughLimits(summary,limits),error:""};}
    catch(error){return {result:null,error:error instanceof Error?error.message:String(error)};}
  },[summary,limits]);
  const [selected,setSelected]=useState("");
  const [query,setQuery]=useState("");
  const [amount,setAmount]=useState("");
  const [masked,setMasked]=useState(false);
  const [message,setMessage]=useState("");
  const [saveError,setSaveError]=useState("");
 if(stored.error)return <section id="lookthrough-limits" data-xray-lookthrough-limits aria-label="Limity expozic po rozkladu ETF" className="space-y-3 rounded-xl border border-[var(--warning)]/25 p-3">
   <h3 className="text-sm font-semibold">Vlastní limity expozic včetně ETF</h3>
   <p role="alert" className="text-xs text-[var(--warning)]">{stored.error}</p>
   <button type="button" className="finance-action" onClick={()=>{setSaveError("");retryLookthroughLimits();}}>Znovu načíst X-Ray limity</button>
 </section>;
 function persist(next:typeof limits){
   try{saveLookthroughLimits(next,raw);setSaveError("");return true;}
   catch(error){setMessage("");setSaveError(error instanceof Error?error.message:String(error));retryLookthroughLimits();return false;}
 }
 if(!data.result)return <p role="alert" className="rounded-xl border border-[var(--warning)]/25 p-3 text-xs text-[var(--warning)]">{data.error}</p>;
  const result=data.result;
  const q=query.trim().toLowerCase();
  const matching=result.positions.filter(p=>!q||(p.ticker+" "+p.name+" "+p.key).toLowerCase().includes(q));
  const choices=matching.slice(0,100);
  const value=Number(amount.replace(",","."));
  const valid=!!selected&&result.positions.some(p=>p.key===selected)&&Number.isFinite(value)&&value>0&&value<=100;
  const statuses={"unavailable":"Nelze vyhodnotit","over-recorded":"Nad limitem v evidenci","uncertain":"Neurčité kvůli nepokrytým datům","within-snapshot":"V limitu pouze v tomto rozkladu"};
  const breaches=result.checks.filter(row=>row.status==="over-recorded").length;
  const uncertain=result.checks.filter(row=>row.status==="uncertain"||row.status==="unavailable").length;
  return <section id="lookthrough-limits" className="finance-surface scroll-mt-24 space-y-3 p-4 sm:p-5" data-xray-lookthrough-limits aria-label="Limity expozic po rozkladu ETF">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-base font-semibold">Vlastní limity expozic včetně ETF</h2>
      <p className="mt-1 text-xs leading-5 text-[var(--muted)]">Samostatné limity pro konkrétní akciovou třídu identifikovanou ISIN. Přímá pozice + identifikované podklady ETF bez modelové proxy. Jmenovatelem je celý analyzovaný X-Ray (akcie, ETF, krypto), nikoli veškerý majetek.</p></div>
      <button type="button" className="finance-action" aria-pressed={masked} onClick={()=>setMasked(v=>!v)}>{masked?"Zobrazit expozice":"Skrýt expozice"}</button>
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      {([["Nad limitem v evidenci",String(breaches)],["Neurčité limity",String(uncertain)],["Nesrovnatelná část X-Ray",pct(result.uncertainPct)]] as const).map(([label,v])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{masked?"••••":v}</p></div>)}
    </div>
    <p className="rounded-xl border border-[var(--warning)]/25 p-3 text-xs leading-5 text-[var(--warning)]">Rozmezí je pouze scénář nad uloženými hodnotami: k doložené expozici přičteme celou nerozloženou hodnotu, modelovou proxy a akcie bez stejného doloženého ISIN. Nejde o garantovaný interval skutečné tržní expozice. Zastaralá ocenění, neúplná historie a odlišné akciové třídy nejsou vyřešeny tímto výpočtem.</p>
    <label className="block text-xs">Vyhledat akcii<input aria-label="Vyhledat akcii pro X-Ray limit" value={query} onChange={e=>{setQuery(e.target.value);setSelected("");setAmount("");}} placeholder="Ticker, název nebo ISIN" className="finance-field mt-1 h-10 w-full"/></label>
    <p className="text-xs text-[var(--muted)]">Zobrazeno {choices.length} z {matching.length} odpovídajících instrumentů.</p>
    <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto] sm:items-end" onSubmit={event=>{
      event.preventDefault();if(!valid)return;
      const row=result.positions.find(p=>p.key===selected);if(!row)return;
      if(limits.length>=500&&!limits.some(l=>l.key===selected)){setMessage("Dosažen limit 500 pravidel.");return;}
      if(!persist([...limits.filter(l=>l.key!==selected),{key:selected,label:row.ticker+" · "+row.name,maxWeightPct:value}]))return;
      setMessage("Limit uložen.");setSelected("");setAmount("");
    }}>
      <label className="min-w-0 text-xs">Akcie / ISIN<select aria-label="Akcie pro X-Ray limit" value={selected} onChange={e=>{setSelected(e.target.value);const limit=limits.find(l=>l.key===e.target.value);setAmount(limit?String(limit.maxWeightPct):"");}} className="finance-field mt-1 h-10 w-full">
        <option value="">Vyber akcii s doloženým ISIN</option>{choices.map(p=><option key={p.key} value={p.key}>{p.ticker} · {p.name} · {p.key.slice(11)}</option>)}
      </select></label>
      <label className="text-xs">Max. váha (%)<input aria-label="Maximální X-Ray váha" value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
      <button type="submit" className="finance-action finance-action-primary disabled:opacity-40" disabled={!valid}>Uložit X-Ray limit</button>
    </form>
    {saveError?<p role="alert" className="text-xs text-[var(--warning)]">{saveError}</p>:null}
    <p role="status" className="text-xs text-[var(--muted)]">{message}</p>
    {result.checks.length?<div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
      {result.checks.map(row=><div key={row.key} className="space-y-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="break-words text-sm font-semibold">{row.label}</p><p className="text-xs text-[var(--muted)]">{row.key.slice(11)} · {masked?"••••":"limit "+pct(row.maxWeightPct)}</p></div>
          <p className={!masked&&row.status==="over-recorded"?"text-xs text-[var(--warning)]":"text-xs text-[var(--muted)]"}>{masked?"••••":statuses[row.status]}</p>
          <button type="button" className="finance-action" aria-label={"Odstranit X-Ray limit: "+row.label} onClick={()=>{if(persist(limits.filter(l=>l.key!==row.key)))setMessage("Limit odstraněn.");}}>Odstranit</button>
        </div>
        {!masked?<><p className="text-xs tabular-nums">Doloženo {pct(row.knownPct)} · scénář při přiřazení nejisté části {pct(row.possiblePct)}</p>
          {row.knownPct!==null&&row.possiblePct!==null?<div className="relative flex h-2 overflow-hidden rounded-full bg-white/[.07]"><span className="bg-[var(--accent)]" style={{width:row.knownPct+"%"}}/><span className="bg-amber-400/50" style={{width:Math.max(0,row.possiblePct-row.knownPct)+"%"}}/><span className="absolute inset-y-0 w-0.5 bg-white" style={{left:Math.min(99.8,row.maxWeightPct)+"%"}}/></div>:null}
          <p className="text-xs text-[var(--muted)]">Přímo {money(row.directCzk)} · přes ETF bez proxy {money(row.viaCzk)}{!row.matched?" · ISIN nyní není v rozpoznaných pozicích":""}</p></>:null}
      </div>)}
    </div>:<p className="rounded-xl border border-dashed border-[var(--border)] p-3 text-xs text-[var(--muted)]">Zatím žádné vlastní X-Ray limity.</p>}
    <p className="text-xs text-[var(--muted)]">Limity jsou oddělené od přímých pozic. Databázová záloha a volitelné automatické ukládání jsou dostupné v Nastavení. Neprovádějí obchody.</p>
  </section>;
}
