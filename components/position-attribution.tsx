"use client";
import {useMemo,useState} from "react";
import Link from "next/link";
import type {readPositionAttribution} from "@/lib/server/position-attribution";
type Data=ReturnType<typeof readPositionAttribution>;
type Sort="gain"|"loss"|"dividend"|"interest"|"fee";
const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const kinds=["dividend","interest","fee"] as const;
const labels={dividend:"Dividendy",interest:"Úroky",fee:"Samostatné poplatky"};
export function PositionAttribution({data}:{data:Data}){
 const [sort,setSort]=useState<Sort>("gain"),[query,setQuery]=useState(""),[masked,setMasked]=useState(false),[limit,setLimit]=useState(30);
 const rows=useMemo(()=>{
   const q=query.trim().toLocaleLowerCase("cs-CZ");
   const value=(r:Data["positions"][number])=>sort==="gain"||sort==="loss"?r.completePnlCzk:r.flows[sort].count>0?r.flows[sort].knownCzk:null;
   return data.positions.filter(r=>!q||[r.symbol,r.name,r.provider,r.assetId].some(v=>v.toLocaleLowerCase("cs-CZ").includes(q))).sort((a,b)=>{
     if(masked)return a.symbol.localeCompare(b.symbol)||a.assetId.localeCompare(b.assetId);
     const x=value(a),y=value(b);
     if(x===null&&y!==null)return 1;if(y===null&&x!==null)return -1;
     return (x===null||y===null?0:(sort==="loss"||sort==="fee"?x-y:y-x))||a.symbol.localeCompare(b.symbol)||a.assetId.localeCompare(b.assetId);
   });
 },[data,sort,query,masked]);
 const fmt=(n:number|null)=>masked?"••••":money(n);
 const max=Math.max(1,...data.positions.map(r=>Math.abs(r.knownPnlCzk)));
 return <div className="space-y-4" data-position-attribution>
   <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
     {([["Doložený součet P/L",data.knownPnlCzk],["Kladné součty pozic",data.positiveCzk],["Záporné součty pozic",data.negativeCzk],["Kompletní P/L otevřených pozic",data.completePnlCzk]] as const).map(([label,v])=><div key={label} className="finance-surface p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{fmt(v)}</p></div>)}
   </div>
   <p className="text-xs text-[var(--muted)]">{data.holdingCount-data.missingPnlCount}/{data.holdingCount} evidovaných pozic má P/L. Součty jsou z posledních uložených ocenění, ne nutně ze stejného dne.</p>
   <div className="grid gap-2 sm:grid-cols-3">
     {kinds.map(k=><div key={k} className="finance-surface p-3"><p className="text-xs text-[var(--muted)]">{labels[k]} · evidované podepsané toky</p><p className="mt-1 text-xl font-semibold tabular-nums">{fmt(data.totals[k].knownCzk)}</p><p className="text-xs text-[var(--muted)]">{data.totals[k].count} záznamů · {data.totals[k].missing} bez částky v Kč</p><p className="text-xs text-[var(--muted)]">Bez instrumentu: {fmt(data.unassigned[k].knownCzk)} ({data.unassigned[k].count} záznamů)</p></div>)}
   </div>
   <section className="finance-surface space-y-3 p-4">
     <h2 className="text-base font-semibold">Rozklad podle přesného instrumentu</h2>
     <div className="flex flex-wrap gap-2"><input aria-label="Hledat instrument v rozkladu P/L" placeholder="Ticker, název, platforma" className="finance-field h-9 min-w-0 flex-1" value={query} onChange={e=>{setQuery(e.target.value);setLimit(30);}}/><select aria-label="Řazení rozkladu P/L" className="finance-field h-9" disabled={masked} value={sort} onChange={e=>{setSort(e.target.value as Sort);setLimit(30);}}><option value="gain">Nejvyšší P/L</option><option value="loss">Nejnižší P/L</option><option value="dividend">Dividendy</option><option value="interest">Úroky</option><option value="fee">Poplatky (od nejzápornějších)</option></select><button type="button" className="finance-action" aria-pressed={masked} onClick={()=>setMasked(v=>!v)}>{masked?"Zobrazit částky":"Skrýt částky"}</button></div>
     <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[790px] text-left"><thead><tr><th>Instrument</th><th className="text-right">Nerealizovaný P/L</th><th className="text-right">Dividendy</th><th className="text-right">Úroky</th><th className="text-right">Poplatky</th></tr></thead><tbody>
       {rows.slice(0,limit).map(r=><tr key={r.assetId}><td><Link prefetch={false} href={"/investments/"+encodeURIComponent(r.symbol)+"?asset="+encodeURIComponent(r.assetId)} className="font-semibold text-[var(--accent)]">{r.symbol} ↗</Link><p className="text-xs text-[var(--muted)]">{r.name} · {r.provider}</p></td><td className="text-right"><p className="tabular-nums">{fmt(r.completePnlCzk)}</p>{r.missingPnlCount>0?<p className="text-[10px] text-[var(--warning)]">Částečně doloženo: {fmt(r.knownPnlCzk)} · {r.missingPnlCount} chybí</p>:r.holdingCount===0?<p className="text-[10px] text-[var(--muted)]">Bez evidované otevřené pozice</p>:null}{!masked&&r.holdingCount>0?<div className="ml-auto mt-1 flex h-1 w-20 justify-center rounded-full bg-white/10"><div className={r.knownPnlCzk>=0?"bg-[var(--accent)]":"bg-[var(--danger)]"} style={{width:Math.abs(r.knownPnlCzk)/max*100+"%"}}/></div>:null}</td>{kinds.map(k=><td key={k} className="text-right tabular-nums">{fmt(r.flows[k].count>0?r.flows[k].knownCzk:null)}{r.flows[k].missing>0?<p className="text-[10px] text-[var(--warning)]">{r.flows[k].missing} bez Kč</p>:null}</td>)}</tr>)}
     </tbody></table></div>
     {!rows.length?<p className="text-xs text-[var(--muted)]">Žádné odpovídající instrumenty.</p>:null}
     {rows.length>limit?<button className="finance-action" type="button" onClick={()=>setLimit(n=>n+30)}>Zobrazit dalších 30</button>:null}
     <p className="text-xs leading-5 text-[var(--muted)]">Samostatné podepsané transakční toky za celou evidovanou historii, nikoli výnos za stejné období jako P/L. Poplatky uvnitř obchodů nejsou zde zahrnuté, záporné korekce nejsou převáděny na kladné příjmy. Nula v součtu není důkaz kompletní historie. Částky se nesčítají do celkového realizovaného zisku. Shodné tickery se neslučují bez přesného ID; ETF nejsou rozložena do akcií.</p>
   </section>
 </div>;
}
