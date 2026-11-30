"use client";

import {useMemo,useState,useSyncExternalStore} from "react";
import Link from "next/link";
import {providerLabel} from "@/lib/provider-visuals";
import {evaluatePositionLimits,parsePositionLimits,readPositionLimits,serverPositionLimits,subscribePositionLimits,savePositionLimits,type RiskHolding} from "@/lib/shared/direct-position-risk";

const pct=(value:number|null)=>value===null?"—":value.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const money=(value:number)=>value.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";

export function DirectPositionRisk({holdings,staleAccounts}:{holdings:RiskHolding[];staleAccounts:number}){
  const raw=useSyncExternalStore(subscribePositionLimits,readPositionLimits,serverPositionLimits);
  const limits=useMemo(()=>parsePositionLimits(raw),[raw]);
  const data=useMemo(()=>evaluatePositionLimits(holdings,limits),[holdings,limits]);
  const [selected,setSelected]=useState("");
  const [cap,setCap]=useState("");
  const [masked,setMasked]=useState(false);
  const [message,setMessage]=useState("");
  const over=data.checks.filter(row=>row.status==="over").length;
  const unknown=data.checks.filter(row=>row.status==="unknown").length;
  const topFive=data.positions.slice(0,5).reduce((sum,p)=>sum+(p.weightPct??0),0);
  const value=Number(cap.replace(",","."));
  const valid=!!selected&&data.positions.some(p=>p.assetId===selected)&&Number.isFinite(value)&&value>0&&value<=100;
  return <div className="space-y-4" data-position-risk>
    <p className="text-xs leading-5 text-[var(--muted)]">Váhy jsou počítány z kladných evidovaných tržních hodnot pozic, nikoliv z celého majetku, vkladů nebo podkladových akcií ETF. Limity určuješ ty; nejde o doporučení k obchodu.</p>
    {staleAccounts>0||data.excludedCount>0?<p role="status" className="rounded-xl border border-[var(--warning)]/25 p-3 text-xs text-[var(--warning)]">Poslední dostupná ocenění: {staleAccounts} zastaralých účtů; {data.excludedCount} pozic bez kladné konečné hodnoty mimo výpočet. Výsledky nejsou zárukou úplného aktuálního portfolia.</p>:null}
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Největší přímá pozice</p><p className="mt-1 text-lg font-semibold">{masked?"••••":pct(data.positions[0]?.weightPct??null)}</p></div>
      <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Koncentrace TOP 5</p><p className="mt-1 text-lg font-semibold">{masked?"••••":pct(data.total>0?topFive:null)}</p></div>
      <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Nad vlastním limitem</p><p className="mt-1 text-lg font-semibold">{masked?"••••":over+" / "+limits.length}</p>{!masked&&unknown>0?<p className="text-xs text-[var(--muted)]">{unknown} nelze vyhodnotit</p>:null}</div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold">Moje limity přímých pozic</p>
      <button type="button" aria-pressed={masked} onClick={()=>setMasked(v=>!v)} className="finance-action">{masked?"Zobrazit hodnoty":"Skrýt hodnoty"}</button>
    </div>
    <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto] sm:items-end" onSubmit={event=>{
      event.preventDefault();if(!valid)return;
      const asset=data.positions.find(p=>p.assetId===selected);if(!asset)return;
      savePositionLimits([...limits.filter(l=>l.assetId!==selected),{assetId:selected,label:asset.symbol+" · "+asset.name,maxWeightPct:value}]);
      setMessage("Limit uložen.");setSelected("");setCap("");
    }}>
      <label className="min-w-0 text-xs">Instrument
        <select value={selected} onChange={event=>{const id=event.target.value;setSelected(id);const existing=limits.find(l=>l.assetId===id);setCap(existing?String(existing.maxWeightPct):"");setMessage("");}} className="finance-field mt-1 h-10 w-full">
          <option value="">Vyber evidovanou pozici</option>
          {data.positions.map(p=><option key={p.assetId} value={p.assetId}>{p.symbol} · {p.name} · {p.providers.map(providerLabel).join(", ")} · {p.assetId}</option>)}
        </select>
      </label>
      <label className="text-xs">Max. váha (%)
        <input value={cap} onChange={e=>setCap(e.target.value)} inputMode="decimal" placeholder="např. 5" className="finance-field mt-1 h-10 w-full" />
      </label>
      <button type="submit" disabled={!valid} className="finance-action finance-action-primary disabled:opacity-40">Uložit limit</button>
    </form>
    <p role="status" className="text-xs text-[var(--muted)]">{message}</p>
    {data.checks.length?<div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
      {data.checks.map(row=><div key={row.assetId} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="min-w-0 flex-1">
          {row.position?<Link prefetch={false} href={"/investments/"+encodeURIComponent(row.position.symbol)+"?asset="+encodeURIComponent(row.assetId)} className="break-words text-sm font-semibold hover:text-[var(--accent)]">{row.label} ↗</Link>:<p className="break-words text-sm font-semibold">{row.label}</p>}
          <p className="mt-1 text-xs text-[var(--muted)]">{masked?"••••":pct(row.weightPct)+" / limit "+pct(row.maxWeightPct)}</p>
          {!masked&&row.weightPct!==null?<div className="finance-meter mt-2"><div style={{width:Math.min(100,row.weightPct)+"%",backgroundColor:row.status==="over"?"var(--warning)":"var(--accent)"}} /></div>:null}
        </div>
        <div className="text-right text-xs">
          <p className={!masked&&row.status==="over"?"text-[var(--warning)]":"text-[var(--muted)]"}>{masked?"••••":row.status==="over"?"Nad limitem":row.status==="within"?"V limitu":"Hodnota nedostupná"}</p>
          {!masked&&row.excessCzk!==null?<p className="mt-1 text-[var(--muted)]">Nad hranicí při dnešním jmenovateli: {money(row.excessCzk)}</p>:null}
        </div>
        <button type="button" aria-label={"Odstranit limit: "+row.label} onClick={()=>{savePositionLimits(limits.filter(l=>l.assetId!==row.assetId));setMessage("Limit odstraněn.");}} className="finance-action">Odstranit</button>
      </div>)}
    </div>:<p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted)]">Zatím nemáš žádné vlastní limity. Přidej pozici a procentuální hranici.</p>}
    <p className="text-xs text-[var(--muted)]">Limity jsou uloženy jen v tomto prohlížeči. Chybějící pozice není automaticky považována za nulovou expozici.</p>
  </div>;
}
