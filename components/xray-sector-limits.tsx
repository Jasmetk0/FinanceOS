"use client";
import {useMemo,useState,useSyncExternalStore} from "react";
import {XRAY_EQUITY_SECTORS,isXRaySector} from "@/lib/xray/sector-labels";
import {evaluateSectorLimits,parseSectorLimits,readSectorLimits,serverSectorLimits,subscribeSectorLimits,saveSectorLimits} from "@/lib/xray/sector-limits";
import type {XRaySectorResult} from "@/lib/xray/sector-exposure";
const pct=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const statusLabels={"unavailable":"Nelze vyhodnotit","over-recorded":"Nad limitem v evidenci","uncertain":"Neurčité","within-snapshot":"V limitu pouze v tomto rozkladu"};
export function XRaySectorLimits({report}:{report:XRaySectorResult}){
 const raw=useSyncExternalStore(subscribeSectorLimits,readSectorLimits,serverSectorLimits);
 const limits=useMemo(()=>parseSectorLimits(raw),[raw]);
 const data=useMemo(()=>{
   try{return {result:evaluateSectorLimits(report,limits),error:""};}
   catch(error){return {result:null,error:error instanceof Error?error.message:String(error)};}
 },[report,limits]);
 const [selected,setSelected]=useState("");
 const [amount,setAmount]=useState("");
 const value=Number(amount.replace(",","."));
 const valid=isXRaySector(selected)&&Number.isFinite(value)&&value>0&&value<=100;
 if(!data.result)return <p role="alert" className="text-xs text-[var(--warning)]">{data.error}</p>;
 return <div id="sector-limits" className="mt-4 scroll-mt-24 space-y-3 rounded-xl border border-[var(--border)] p-3" data-xray-sector-limits>
   <h3 className="text-sm font-semibold">Vlastní sektorové limity</h3>
   <p className="text-xs leading-5 text-[var(--muted)]">Limity se vztahují k celé evidované hodnotě X-Ray, nikoli pouze ke klasifikovaným akciím. Neklasifikovaná část {pct(data.result.unknownPct)} se v krajním scénáři přiřadí celá jednomu sektoru. Jde o konzervativní scénář, nikoli odhad skutečného sektoru, živá data nebo obchodní doporučení. Krypto i modelová proxy jsou již v neklasifikované části.</p>
   <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto] sm:items-end" onSubmit={event=>{
     event.preventDefault();if(!valid||!isXRaySector(selected))return;
     saveSectorLimits([...limits.filter(l=>l.sector!==selected),{sector:selected,label:selected,maxWeightPct:value}]);
     setSelected("");setAmount("");
   }}>
     <label className="text-xs">Sektor<select aria-label="Sektor pro limit" value={selected} onChange={event=>{setSelected(event.target.value);const found=limits.find(l=>l.sector===event.target.value);setAmount(found?String(found.maxWeightPct):"");}} className="finance-field mt-1 h-10 w-full">
       <option value="">Vyber sektor</option>{XRAY_EQUITY_SECTORS.map(sector=><option key={sector}>{sector}</option>)}
     </select></label>
     <label className="text-xs">Max. váha (%)<input aria-label="Maximální sektorová váha" value={amount} inputMode="decimal" onChange={event=>setAmount(event.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
     <button type="submit" className="finance-action finance-action-primary disabled:opacity-40" disabled={!valid}>Uložit sektorový limit</button>
   </form>
   {data.result.checks.length?<div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
     {data.result.checks.map(row=><div key={row.sector} className="p-3">
       <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{row.label} · limit {pct(row.maxWeightPct)}</p><p className={row.status==="over-recorded"||row.status==="uncertain"?"text-xs text-[var(--warning)]":"text-xs text-[var(--muted)]"}>{statusLabels[row.status]}</p><button type="button" className="finance-action" aria-label={"Odstranit sektorový limit: "+row.sector} onClick={()=>saveSectorLimits(limits.filter(l=>l.sector!==row.sector))}>Odstranit</button></div>
       <p className="mt-1 text-xs tabular-nums">Doloženo {pct(row.knownPct)} · krajní scénář {pct(row.possiblePct)}</p>
       {row.knownPct!==null&&row.possiblePct!==null?<div className="relative mt-2 flex h-2 overflow-hidden rounded-full bg-white/[.07]"><span className="bg-[var(--accent)]" style={{width:row.knownPct+"%"}}/><span className="bg-amber-400/50" style={{width:Math.max(0,row.possiblePct-row.knownPct)+"%"}}/><span className="absolute inset-y-0 w-0.5 bg-white" style={{left:Math.min(99.8,row.maxWeightPct)+"%"}}/></div>:null}
     </div>)}
   </div>:<p className="text-xs text-[var(--muted)]">Zatím žádné sektorové limity.</p>}
   <p className="text-xs text-[var(--muted)]">Uložení v prohlížeči; databázová kopie je dostupná v Nastavení → Záloha investičních plánů.</p>
 </div>;
}
