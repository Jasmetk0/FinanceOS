"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useEffect,useMemo,useRef,useState} from "react";
import type {DividendInstrumentEvidence} from "@/lib/server/dividend-instrument-evidence";
import type {UnassignedIncomeDate} from "@/lib/server/monthly-income-evidence";
import {groupDividendInstruments} from "@/lib/shared/dividend-instruments";
import {parseDividendInstrumentResponse} from "@/lib/shared/income-response";
import {providerLabel} from "@/lib/provider-visuals";
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
export function DividendInstrumentExplorer({asOf,provider}:{asOf:string;provider:string|null}){
 const [rows,setRows]=useState<DividendInstrumentEvidence[]|null>(null);
 const [unassignedDates,setUnassignedDates]=useState<UnassignedIncomeDate[]>([]);
 const unassignedCount=unassignedDates.filter(r=>provider===null||r.provider===provider).reduce((sum,r)=>sum+r.count,0);
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [limit,setLimit]=useState(30);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 const groups=useMemo(()=>groupDividendInstruments(rows??[],provider),[rows,provider]);
 const identified=groups.filter(g=>g.assetId!==null);
 const unknown=groups.find(g=>g.assetId===null);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   setStatus("loading");setRows(null);setUnassignedDates([]);setLimit(30);
   try{
     const response=await fetch("/api/reports/dividend-instruments?asOf="+encodeURIComponent(asOf),{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=parseDividendInstrumentResponse(await response.json(),asOf);
     if(!body)throw Error("Wrong evidence");
     if(!controller.signal.aborted){setRows(body.rows);setUnassignedDates(body.unassignedDates);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 return <section aria-label="Dividendy podle instrumentů" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="font-semibold">Dividendy podle instrumentů</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Stejné období a filtr poskytovatele jako výše. Znaménka oprav zůstávají zachována. Identita vychází z evidovaného ID, nikoli pouze tickeru; data bez platného instrumentu zůstávají oddělená. Detail se načítá na vyžádání a může zahrnout novější import než souhrn stránky.</p>
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":rows?"Obnovit dividendy podle instrumentů":"Načíst dividendy podle instrumentů"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Načtení se nepodařilo.</p>:null}
  {rows?<><p role="status" className="text-xs text-[var(--muted)]">{identified.length} identifikovaných instrumentů · {groups.reduce((sum,g)=>sum+g.missingCount,0)} záznamů bez použitelné Kč částky.</p>
   {unassignedCount>0?<p role="status" data-dividend-unassigned-dates={unassignedCount} className="text-xs text-[var(--warning)]">{unassignedCount} dividendových transakcí nemá platné datum. Nelze určit jejich období; nejsou součástí níže uvedených částek. Nejde o totéž jako chybějící identita instrumentu.</p>:null}
   {unknown?<div data-unassigned-dividends="" className="rounded-lg border border-[var(--warning)]/30 p-3 text-xs"><strong>Dividendy bez přiřazeného instrumentu: {money(unknown.valueCzk)}</strong><p>{unknown.knownCount+unknown.missingCount} záznamů · {unknown.missingCount} bez použitelné Kč částky. Nejsou ztraceny ani rozdělovány odhadem.</p></div>:null}
   {identified.length?<ScrollableAnalysisTable label="Tabulka dividendových instrumentů"><table className="finance-data-table w-full min-w-[680px] text-left">
    <thead><tr><th>Instrument</th><th>Známé dividendy v Kč</th><th>Záznamy / chybějící Kč</th><th>Poslední evidovaný den</th><th>Poskytovatelé</th></tr></thead>
    <tbody>{identified.slice(0,limit).map(g=><tr key={g.assetId} data-dividend-instrument={g.assetId}>
     <td><p className="font-semibold">{g.symbol}</p><p className="text-xs text-[var(--muted)]">{g.name} · {g.assetId}</p></td>
     <td className="tabular-nums">{money(g.valueCzk)}</td><td>{g.knownCount+g.missingCount} / {g.missingCount}</td><td>{g.latestDate}</td><td>{g.providers.map(providerLabel).join(", ")}</td>
    </tr>)}</tbody>
   </table></ScrollableAnalysisTable>:<p className="text-xs text-[var(--muted)]">Pro tento filtr nejsou dostupné dividendy přiřazené instrumentům.</p>}
   {identified.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+30)}>Zobrazit další dividendové instrumenty</button>:null}
   <p className="text-xs text-[var(--muted)]">Jde o známé evidované částky, nikoli dividendový výnos v % nebo potvrzený čistý příjem. Historie může být neúplná.</p>
  </>:null}
 </section>;
}
