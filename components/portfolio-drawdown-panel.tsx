"use client";
import {useMemo,useState} from "react";
import type {calculateDietzReport} from "@/lib/shared/portfolio-dietz";
import {portfolioDrawdown} from "@/lib/shared/portfolio-drawdown";
const pct=(v:number)=>v.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function PortfolioDrawdownPanel({report}:{report:ReturnType<typeof calculateDietzReport>}){
 const result=useMemo(()=>{
   try{return {data:portfolioDrawdown(report),error:null};}
   catch(error){return {data:null,error:error instanceof Error?error.message:String(error)};}
 },[report]);
 const [open,setOpen]=useState(false);
 const d=result.data;
 return <section className="space-y-3 rounded-xl border border-[var(--border)] p-3" data-portfolio-drawdown aria-label="Historické riziko portfolia očištěné o toky">
   <h3 className="text-sm font-semibold">Propady portfolia očištěné o evidované toky</h3>
   {!d?<p role="status" className="text-xs text-[var(--warning)]">{result.error??report.linkedReason??"Nedostatek doložených ocenění."}</p>:<>
     <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
       {([["Největší propad",pct(d.maxDrawdownPct)],["Pod vrcholem ke konci",pct(d.currentDrawdownPct)],["Nejdelší doba pod vrcholem",d.longestUnderwaterDays+" dní"],["Nyní pod vrcholem",d.underwaterDays+" dní"]] as const).map(([label,value])=><div key={label} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value}</p></div>)}
     </div>
     {d.peakDate?<p className="text-xs text-[var(--muted)]">Vrchol {d.peakDate} → dno {d.troughDate} · {d.recoveryDate?"Obnoveno "+d.recoveryDate+" ("+d.recoveryDays+" dní od vrcholu)":"Do konce období neobnoveno"}</p>:<p className="text-xs text-[var(--muted)]">Ve sledovaných bodech nebyl zaznamenán propad.</p>}
     <button type="button" className="finance-action" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Skrýt graf propadů portfolia":"Zobrazit graf propadů portfolia"}</button>
     {open?<div className="finance-scrollbar overflow-x-auto rounded-lg border border-[var(--border)]">
       <svg viewBox="0 0 960 240" className="block h-auto min-w-[560px] w-full" role="img" aria-label="Odhad propadů portfolia na doložených datech">
         {[0,.25,.5,.75,1].map(t=><g key={t}><line x1="62" x2="944" y1={18+t*184} y2={18+t*184} stroke="currentColor" opacity=".12" strokeDasharray="3 4"/><text x="54" y={22+t*184} fontSize="11" textAnchor="end" fill="currentColor">{pct(t*Math.min(-1,d.maxDrawdownPct))}</text></g>)}
         {d.points.map(p=>{
           const start=Date.parse(d.points[0].date),duration=Date.parse(d.points[d.points.length-1].date)-start;
           const x=62+882*(Date.parse(p.date)-start)/Math.max(1,duration);
           const y=18+184*p.pct/Math.min(-1,d.maxDrawdownPct);
           return <circle key={p.date} cx={x} cy={y} r={d.points.length>500?1.6:2.6} fill="#f08fb8"><title>{p.date}: {pct(p.pct)}</title></circle>;
         })}
         <text x="62" y="226" fontSize="11" fill="currentColor">{d.points[0].date}</text><text x="944" y="226" textAnchor="end" fontSize="11" fill="currentColor">{d.points[d.points.length-1].date}</text>
       </svg>
     </div>:null}
   </>}
   <p className="text-xs leading-5 text-[var(--muted)]">Odhad z řetězeného Modified Dietz, nikoli změna nominální hodnoty účtu ani přesný TWR. Vrcholy a dna platí pouze pro doložené dny zvoleného období. Délka pod vrcholem se měří od posledního vrcholu do pozorované obnovy nebo konce období. V grafu se neinterpolují mezilehlá ocenění. Při neplatném řetězci se riziko neodhaduje.</p>
 </section>;
}
