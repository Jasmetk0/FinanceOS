"use client";
import {useState} from "react";
import type {calculateIssuerLocations} from "@/lib/xray/issuer-location-exposure";
const pct=(v:number)=>v.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const money=(v:number)=>v.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
export function XRayIssuerLocations({result:r}:{result:ReturnType<typeof calculateIssuerLocations>}){
 const [masked,setMasked]=useState(false),[expanded,setExpanded]=useState(false);
 const fmt=(v:number)=>masked?"••••":money(v);
 const weight=(v:number)=>masked?"••••":pct(v);
 const rows=masked?[...r.locations].sort((a,b)=>a.location.localeCompare(b.location)):r.locations;
 return <section className="finance-surface space-y-3 p-4" data-xray-issuer-locations>
   <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold">Geografická evidence · iShares Location</h2><p className="text-xs text-[var(--muted)]">Doslovná klasifikace emitenta z přijatých fyzických ETF, nikoli odhad země tržeb, domicilu nebo měnového rizika.</p></div><button type="button" className="finance-action" aria-pressed={masked} onClick={()=>setMasked(v=>!v)}>{masked?"Zobrazit hodnoty":"Skrýt hodnoty"}</button></div>
   <div className="grid gap-2 sm:grid-cols-3">{([["Klasifikováno",fmt(r.knownCzk)],["Pokrytí celého X-Ray",weight(r.coveragePct)],["Neurčeno",fmt(r.unknownCzk)]] as const).map(([label,v])=><div key={label} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p></div>)}</div>
   {!masked?<div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-[var(--accent)]" style={{width:Math.min(100,r.coveragePct)+"%"}}/></div>:null}
   {rows.slice(0,expanded?rows.length:12).map(row=><div key={row.location} className="space-y-1"><div className="flex justify-between gap-2 text-sm"><span>{row.location}</span><span className="tabular-nums">{fmt(row.valueCzk)} · {weight(row.weightPct)}</span></div>{!masked?<div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-[var(--accent)]" style={{width:Math.min(100,row.weightPct)+"%"}}/></div>:null}</div>)}
   {!rows.length?<p role="status" className="text-xs text-[var(--warning)]">Žádná doložená Location. Staré uložené složení může vyžadovat úspěšnou aktualizaci emitenta.</p>:null}
   {rows.length>12?<button type="button" className="finance-action" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?"Zobrazit méně":"Všechny lokality ("+rows.length+")"}</button>:null}
   <details className="rounded-lg border border-[var(--border)] p-3"><summary className="cursor-pointer text-sm font-medium">Pokrytí jednotlivých ETF</summary><div className="finance-scrollbar mt-2 overflow-x-auto"><table className="finance-data-table w-full min-w-[480px] text-left"><thead><tr><th>ETF</th><th>Datum</th><th className="text-right">Doloženo</th><th className="text-right">Neurčeno</th></tr></thead><tbody>{r.funds.map((f,i)=><tr key={JSON.stringify([f.isin,f.symbol,i])}><td>{f.symbol}</td><td>{f.asOf??"—"}</td><td className="text-right">{fmt(f.classifiedCzk)} · {weight(f.coveragePct)}</td><td className="text-right">{fmt(f.unknownCzk)}</td></tr>)}</tbody></table></div></details>
   <p className="text-xs leading-5 text-[var(--muted)]">Jmenovatel je celé X-Ray portfolio (kladné akcie, ETF, krypto). Přímé pozice {fmt(r.directUnknownCzk)} a modelové proxy {fmt(r.proxyUnknownCzk)} jsou zahrnuté v neurčené části, nikoli přičtené navíc. Neznámé lokality nejsou rozdělovány podle známé části. Zatím pouze pole Location z iShares; jiné fondy, starší cache bez pole a konfliktní sloučené řádky zůstávají neurčené.</p>
 </section>;
}
