"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useEffect,useRef,useState} from "react";
import type {readDistributionTaxEvidence} from "@/lib/server/distribution-tax-evidence";
type Result=ReturnType<typeof readDistributionTaxEvidence>;
const labels={ordinary:"Běžná dividenda dle typu zdroje",other:"Jiný typ distribuce",unknown:"Neověřený typ",withholding:"Samostatná srážková daň"};
const amount=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:8});
const format=(v:{currency:string;amount:number}|null)=>v?amount(v.amount)+" "+v.currency:"Nedoloženo";
export function DistributionTaxEvidence({year}:{year:number}){
 const [result,setResult]=useState<Result|null>(null);
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [limit,setLimit]=useState(20);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   setStatus("loading");setResult(null);setLimit(20);
   try{
     const response=await fetch("/api/reports/distribution-tax-evidence?year="+year,{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=await response.json();if(body.year!==year||!Array.isArray(body.details)||!Array.isArray(body.totals)||!Number.isInteger(body.unassignedDateCount)||body.unassignedDateCount<0||!Array.isArray(body.unassignedDatesByProvider))throw Error("Invalid evidence");
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 return <section aria-label="Dividendové daňové podklady" className="space-y-3 rounded-lg border border-[var(--border)] p-3">
  <h3 className="font-semibold">Dividendové daňové podklady</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Evidované distribuce (včetně překlasifikovaných úroků a distribucí k prověření) a samostatné srážkové daně investičních účtů za vybraný rok. Trading 212 může pod dividendami uvádět i vrácení kapitálu, úroky nebo jiné distribuce. Typ zdroje není právní klasifikace. Kandidátní hrubá částka je počet × hrubá částka na akcii v měně instrumentu. Částka v měně účtu není označena jako čistá dividenda.</p>
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit dividendové podklady":"Načíst dividendové podklady"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Evidence se nepodařila načíst.</p>:null}
  {result?<>{result.unassignedDateCount>0?<div role="status" data-distribution-unassigned-dates={result.unassignedDateCount} className="rounded-lg border border-[var(--warning)]/30 p-3 text-xs leading-5 text-[var(--warning)]"><p>{result.unassignedDateCount} distribucí nebo srážkových daní nemá platné datum. Nelze určit jejich rok; nejsou zahrnuty do částek ani počtů níže.</p>{result.unassignedDatesByProvider.map(row=><p key={row.provider+":"+row.kind}>{row.provider} · {row.kind==="withholding"?"srážková daň":"distribuce"}: {row.count}</p>)}</div>:null}<div className="grid gap-2 sm:grid-cols-4">
    {(Object.keys(labels) as (keyof typeof labels)[]).map(k=><div key={k} className="rounded-lg bg-[var(--panel-soft)] p-3"><p className="text-xs text-[var(--muted)]">{labels[k]}</p><p data-distribution-count={k} className="font-semibold tabular-nums">{result.counts[k]}</p></div>)}
   </div>
   <p className="text-xs text-[var(--muted)]">{result.grossCount} z {result.counts.ordinary} běžných dividend má kandidátní hrubou částku; {result.duplicateCount} záznamů se sdílenou referencí v účtu napříč uloženou historií vyloučeno z kandidátních součtů.</p>
   <div className="grid gap-2 sm:grid-cols-3">
    {result.totals.map(t=><div key={t.metric+":"+t.currency} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{t.metric==="gross"?"Kandidátní hrubé":"Částka v měně účtu"} · {t.count} záznamů</p><p data-distribution-total={t.metric+":"+t.currency} className="font-semibold tabular-nums">{amount(t.amount)} {t.currency}</p></div>)}
   </div>
   <p className="text-sm">Samostatné evidované daňové pohyby: <strong data-distribution-tax="">{amount(result.tax.knownCzk)}{result.tax.knownCzk===null?"":" Kč"}</strong> · {result.tax.knownCount} s Kč částkou, {result.tax.missingCount} bez ní. Zachována znaménka; bez párování s dividendami.</p>
   {result.details.length?<ScrollableAnalysisTable label="Tabulka dividendových podkladů"><table className="finance-data-table w-full min-w-[850px] text-left"><thead><tr><th>Datum / instrument</th><th>Typ zdroje / ISIN</th><th>Kandidátní hrubá</th><th>Částka v měně účtu</th><th>Evidovaný tok Kč</th></tr></thead><tbody>
    {result.details.slice(0,limit).map(d=><tr key={d.id} data-distribution-row={d.id}><td>{d.date} · {d.symbol??"?"}<p className="text-xs text-[var(--muted)]">{d.provider}</p></td><td>{labels[d.classification]}<p className="text-xs text-[var(--muted)]">{d.type??"?"} · {d.isin??"ISIN nedoložen"}</p>{d.duplicateReference?<p className="text-xs text-[var(--warning)]">Duplicitní reference napříč historií</p>:null}</td><td>{format(d.grossCandidate)}</td><td>{format(d.accountAmount)}</td><td>{amount(d.recordedCzk)}</td></tr>)}
   </tbody></table></ScrollableAnalysisTable>:<p className="text-xs text-[var(--muted)]">V tomto roce nejsou dostupné záznamy v rozsahu přehledu.</p>}
   {result.details.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+20)}>Zobrazit další distribuce</button>:null}
   {result.truncated?<p className="text-xs text-[var(--muted)]">Detail omezen na 100 záznamů, součty zahrnují všechny.</p>:null}
   <p className="text-xs leading-5 text-[var(--warning)]">Daňová země, skutečná čistá dividenda a srážková daň konkrétní výplaty nejsou potvrzeny. ISIN ani měna neurčují zemi zdanění. Částky v různých měnách nesčítáme, rozdílem hrubé a účetní částky neodvozujeme daň. Pro daňový zápočet potřebujeme potvrzení brokera a ověření právní metodiky.</p>
  </>:null}
 </section>;
}
