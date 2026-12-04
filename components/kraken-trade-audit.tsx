"use client";
import {useEffect,useRef,useState} from "react";
import type {readKrakenTradeAudit} from "@/lib/server/kraken-trade-ledger";
type Result=ReturnType<typeof readKrakenTradeAudit>;
const labels={matched:"Shoda obou stran",missing:"Chybějící strana",conflict:"Nesoulad",unsupported:"Nepodporovaný obchod"};
const fmt=(n:number|null)=>n===null?"Nedoloženo":String(n);
export function KrakenTradeAudit({years,asOf}:{years:number[];asOf:string}){
 const options=[...new Set([Number(asOf.slice(0,4)),...years.filter(y=>y>=1900&&y<=Number(asOf.slice(0,4)))])].sort((a,b)=>b-a);
 const [year,setYear]=useState(options[0]);
 return <section aria-label="Audit směn Kraken" className="space-y-3">
 <p className="text-xs text-[var(--muted)]">Porovnání nákupů a prodejů se dvěma účetními pohyby podle stejného účtu a reference obchodu. Poplatky a čistá množství v původních aktivech; bez dalších transakcí v hlavní evidenci.</p>
 <label className="block text-xs font-semibold">Rok směn<select aria-label="Rok směn" className="finance-field mt-1 block w-full max-w-sm" value={year} onChange={e=>setYear(Number(e.target.value))}>{options.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
 <YearAudit key={year} year={year}/>
 </section>;
}
function YearAudit({year}:{year:number}){
 const [result,setResult]=useState<Result|null>(null);
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [limit,setLimit]=useState(20);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;setStatus("loading");setResult(null);setLimit(20);
   try{const response=await fetch("/api/reports/kraken-trade-audit?year="+year,{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error();const body=await response.json();if(body.year!==year||!Array.isArray(body.details))throw Error();
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 return <div className="space-y-3">
 <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit audit směn":"Načíst audit směn"}</button>
 {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Audit se nepodařilo načíst.</p>:null}
 {result?<><p data-kraken-audit-count="" className="text-sm">{result.count} evidovaných obchodů v roce · {result.storedLedgerCount} uložených účetních pohybů celkem za celou historii, z toho {result.unlinked} bez reference.</p>
 <div className="grid gap-2 sm:grid-cols-4">{(Object.keys(labels) as (keyof typeof labels)[]).map(k=><div key={k} className="rounded-lg bg-[var(--panel-soft)] p-3"><p className="text-xs text-[var(--muted)]">{labels[k]}</p><p data-kraken-audit-status={k} className="font-semibold tabular-nums">{result.counts[k]}</p></div>)}</div>
 {!result.details.length?<p role="status" className="text-xs text-[var(--muted)]">V tomto roce nejsou evidované obchody v rozsahu auditu.</p>:null}
 {result.details.slice(0,limit).map(d=><div key={d.accountId+":"+d.id} className="min-w-0 break-words rounded-lg border border-[var(--border)] p-3 text-xs"><p className="font-semibold">{d.date} · {d.baseRaw??"?"}/{d.quote} · {d.kind} · {labels[d.status]}</p><p className="break-all text-[var(--muted)]">{d.id}</p>{d.legs.slice(0,20).map(l=><p key={l.id}>{l.asset??"?"} · změna {fmt(l.amount)} · poplatek {fmt(l.fee)} · čistá změna {fmt(l.net)} · {l.id}</p>)}{d.legs.length>20?<p>Prvních 20 účetních pohybů.</p>:null}</div>)}
 {result.details.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+20)}>Zobrazit další směny</button>:null}
 {result.truncated?<p className="text-xs text-[var(--muted)]">Detail omezen na 100 obchodů, počty zahrnují všechny.</p>:null}
 <p className="text-xs text-[var(--warning)]">Shoda není potvrzením úplnosti historie ani daňovým výpočtem. Dosavadní portfolio a FIFO zatím tyto účetní pohyby nepoužívají. Chybějící údaje mohou vyžadovat úplnou synchronizaci; vícestranné a zaokrouhlené obchody zůstávají k prověření.</p>
 </>:null}
 </div>;
}
