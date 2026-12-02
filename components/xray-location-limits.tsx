"use client";
import {useMemo,useState,useSyncExternalStore} from "react";
import {evaluateLocationLimits,parseLocationLimits,readLocationLimits,serverLocationLimits,subscribeLocationLimits,saveLocationLimits} from "@/lib/xray/location-limits";
import type {calculateIssuerLocations} from "@/lib/xray/issuer-location-exposure";
const pct=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const statusLabels={"unavailable":"Nelze vyhodnotit","over-recorded":"Nad limitem v evidenci","uncertain":"Neurčité","within-snapshot":"V limitu pouze v tomto rozkladu"};
export function XRayLocationLimits({report,masked}:{report:ReturnType<typeof calculateIssuerLocations>;masked:boolean}){
 const raw=useSyncExternalStore(subscribeLocationLimits,readLocationLimits,serverLocationLimits);
 const limits=useMemo(()=>parseLocationLimits(raw),[raw]);
 const data=useMemo(()=>{try{return {result:evaluateLocationLimits(report,limits),error:""};}catch(e){return {result:null,error:e instanceof Error?e.message:String(e)};}},[report,limits]);
 const options=useMemo(()=>[...new Set([...report.locations.map(r=>r.location),...limits.map(l=>l.location)])].sort(),[report,limits]);
 const [selected,setSelected]=useState(""),[amount,setAmount]=useState("");
 const value=Number(amount.replace(",","."));
 const valid=!masked&&options.includes(selected)&&Number.isFinite(value)&&value>0&&value<=100;
 const fmt=(n:number|null)=>masked?"••••":pct(n);
 if(!data.result)return <p role="alert" className="text-xs text-[var(--warning)]">{data.error}</p>;
 return <div id="location-limits" data-xray-location-limits className="mt-4 scroll-mt-24 space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="text-sm font-semibold">Vlastní geografické limity</h3>
   <p className="text-xs leading-5 text-[var(--muted)]">Limit platí pro doslovnou klasifikaci iShares Location, nikoli pro zemi tržeb či ekonomické riziko. Neurčená část {fmt(data.result.unknownPct)} se v krajním scénáři přiřadí celá jedné lokalitě. Proxy je v neurčené části již zahrnuta.</p>
   {!masked?<form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto] sm:items-end" onSubmit={e=>{e.preventDefault();if(!valid)return;saveLocationLimits([...limits.filter(l=>l.location!==selected),{location:selected,label:selected,maxWeightPct:value}]);setSelected("");setAmount("");}}>
     <label className="text-xs">Lokalita<select aria-label="Lokalita pro limit" value={selected} onChange={e=>{setSelected(e.target.value);const found=limits.find(l=>l.location===e.target.value);setAmount(found?String(found.maxWeightPct):"");}} className="finance-field mt-1 h-10 w-full"><option value="">Vyber doloženou lokalitu</option>{options.map(l=><option key={l}>{l}</option>)}</select></label>
     <label className="text-xs">Max. váha (%)<input aria-label="Maximální geografická váha" value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
     <button type="submit" className="finance-action finance-action-primary disabled:opacity-40" disabled={!valid}>Uložit geografický limit</button>
   </form>:null}
   {data.result.checks.length?<div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">{data.result.checks.map(r=><div key={r.location} className="p-3">
     <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{r.label} · limit {fmt(r.maxWeightPct)}</p><p className="text-xs text-[var(--muted)]">{masked?"••••":statusLabels[r.status]}</p>{!masked?<button type="button" className="finance-action" aria-label={"Odstranit geografický limit: "+r.location} onClick={()=>saveLocationLimits(limits.filter(l=>l.location!==r.location))}>Odstranit</button>:null}</div>
     <p className="mt-1 text-xs tabular-nums">Doloženo {fmt(r.knownPct)} · krajní scénář {fmt(r.possiblePct)}</p>
     {!masked&&r.knownPct!==null&&r.possiblePct!==null?<div className="relative mt-2 flex h-2 overflow-hidden rounded-full bg-white/[.07]"><span className="bg-[var(--accent)]" style={{width:Math.min(100,r.knownPct)+"%"}}/><span className="bg-amber-400/50" style={{width:Math.max(0,r.possiblePct-r.knownPct)+"%"}}/><span className="absolute inset-y-0 w-0.5 bg-white" style={{left:Math.min(99.8,r.maxWeightPct)+"%"}}/></div>:null}
   </div>)}</div>:<p className="text-xs text-[var(--muted)]">Zatím žádné geografické limity.</p>}
   <p className="text-xs text-[var(--muted)]">Uložení v prohlížeči · databázová záloha v Nastavení. Výsledek platí jen pro evidovaný rozklad.</p>
 </div>;
}
