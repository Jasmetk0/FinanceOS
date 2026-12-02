"use client";
import {useState} from "react";
import {HistoricalPositionComparison} from "./historical-position-comparison";
import {parseHistoricalConcentration} from "@/lib/shared/historical-concentration";
import {validCalendarDate} from "@/lib/shared/time-machine";
const fmt=(n:number|null,digits=2)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:digits});
export function HistoricalConcentration({asOf}:{asOf:string}){
 const [start,setStart]=useState(""),[end,setEnd]=useState(asOf);
 const [report,setReport]=useState<ReturnType<typeof parseHistoricalConcentration>|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const valid=validCalendarDate(start)&&validCalendarDate(end)&&start>="1900-01-01"&&start<end&&end<=asOf;
 async function run(){
   if(!valid||busy)return;
   setBusy(true);setError("");setReport(null);
   try{
     const r=await fetch("/api/analyst/historical-concentration?"+new URLSearchParams({start,end}),{cache:"no-store"});
     if(!r.ok)throw Error("Unavailable");
     setReport(parseHistoricalConcentration(await r.json(),start,end));
   }catch{setError("Historickou koncentraci se nepodařilo sestavit.");}
   finally{setBusy(false);}
 }
 return <section aria-label="Historická koncentrace oceněných instrumentů" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="text-sm font-semibold">Historická koncentrace oceněných instrumentů</h3>
  <p className="text-xs leading-5 text-[var(--warning)]">Orientační rekonstrukce čistých evidovaných obchodů s přesnou cenou k datu. Nejde o skutečné historické držby, celé portfolio ani ETF look-through. Hotovost a neoceněné instrumenty nejsou ve jmenovateli. Doplňkové záznamy nejsou obchody; neověřené změny množství a neurčitelné datum blokují ocenění instrumentu.</p>
  <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs">Počáteční datum koncentrace<input type="date" min="1900-01-01" max={asOf} value={start} disabled={busy} onChange={e=>{setStart(e.target.value);setReport(null);setError("");}} className="finance-field mt-1 h-10 w-full"/></label><label className="text-xs">Koncové datum koncentrace<input type="date" min="1900-01-01" max={asOf} value={end} disabled={busy} onChange={e=>{setEnd(e.target.value);setReport(null);setError("");}} className="finance-field mt-1 h-10 w-full"/></label></div>
  <button type="button" className="finance-action" disabled={!valid||busy} onClick={()=>void run()}>{busy?"Vyhodnocuji…":"Porovnat historickou koncentraci"}</button>
  {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
  {report?<><div className="grid gap-2 sm:grid-cols-2">{([[report.start,report.first],[report.end,report.last]] as const).map(([date,m])=><div key={date} data-concentration-date={date} className="space-y-2 rounded-lg border border-[var(--border)] p-3"><p className="text-sm font-semibold">{date}</p><p className="text-xs">Oceněno {m.valuedCount}/{m.evidenceCount} instrumentů s evidencí</p>{([["Největší instrument",m.largestPct],["Tři největší",m.topThreePct]] as const).map(([label,v])=><div key={label}><p className="text-xs">{label}: {v===null?"Nedoloženo":fmt(v)+" %"}</p>{v!==null?<div aria-hidden="true" className="mt-1 h-2 rounded bg-[var(--border)]"><div className="h-full rounded bg-[var(--accent)]" style={{width:Math.min(100,v)+"%"}}/></div>:null}</div>)}<p className="text-xs">HHI (0–1): {fmt(m.hhi,4)}</p></div>)}</div>
   <p className="text-xs">Společné oceněné instrumenty: {report.commonValuedCount}</p>
   {report.comparable?<div data-concentration-change className="grid gap-2 sm:grid-cols-3">{([["Změna největší váhy",report.change.largestPp," p. b."],["Změna tří největších",report.change.topThreePp," p. b."],["Změna HHI",report.change.hhi,""]] as const).map(([label,v,unit])=><div key={label} className="rounded-lg border border-[var(--border)] p-2"><p className="text-xs">{label}</p><p className="font-semibold">{v===null?"Nedoloženo":fmt(v,4)+unit}</p></div>)}</div>:<p data-concentration-uncomparable className="text-xs text-[var(--warning)]">Oceněná množina se liší nebo chybí. Přímý rozdíl koncentrace není doložen.</p>}
  </>:null}
  {report?<HistoricalPositionComparison key={report.start+"-"+report.end} start={report.start} end={report.end}/>:null}
  <p className="text-xs leading-5 text-[var(--muted)]">HHI je součet druhých mocnin podílů oceněných instrumentů, nikoli investiční doporučení. Shodná množina oceněných instrumentů neprokazuje úplnost historie. Nevyužívají se dnešní ceny ani nejbližší jiné datum. Výsledky se neukládají ani neposílají modelu.</p>
 </section>;
}
