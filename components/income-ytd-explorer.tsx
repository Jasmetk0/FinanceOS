"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useEffect,useMemo,useRef,useState} from "react";
import type {IncomeWindow,WindowIncomeEvidence,UnassignedIncomeDate} from "@/lib/server/monthly-income-evidence";
import {compareIncomeYtd} from "@/lib/shared/income-ytd";
import {providerLabel} from "@/lib/provider-visuals";
type Result={asOf:string;windows:IncomeWindow[];rows:WindowIncomeEvidence[];unassignedDates:UnassignedIncomeDate[]};
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const signed=(n:number|null)=>n===null?"Nedoloženo":(n>0?"+":"")+money(n);
export function IncomeYtdExplorer({asOf}:{asOf:string}){
 const [result,setResult]=useState<Result|null>(null);
 const [provider,setProvider]=useState<string|null>(null);
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 const providers=useMemo(()=>[...new Set([...(result?.rows??[]),...(result?.unassignedDates??[])].filter(r=>r.bucket==="dividend"||r.bucket==="interest").map(r=>r.provider))].sort(),[result]);
 const comparison=useMemo(()=>compareIncomeYtd(result?.rows??[],provider,result?.unassignedDates??[]),[result,provider]);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   setStatus("loading");setResult(null);setProvider(null);
   try{
     const response=await fetch("/api/reports/income-ytd?asOf="+encodeURIComponent(asOf),{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=await response.json();
     if(body.asOf!==asOf||!Array.isArray(body.rows)||!Array.isArray(body.windows)||!Array.isArray(body.unassignedDates))throw Error("Invalid evidence");
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 return <section aria-label="Meziroční porovnání investičních příjmů" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="font-semibold">Meziroční porovnání investičních příjmů</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Od začátku letošního roku do {asOf} proti stejnému kalendářnímu období loni. Dnešní den může být neúplný. Pro 29. únor se v nepřestupném roce použije 28. únor. Vlastní filtr poskytovatele zahrnuje i poskytovatele evidované jen loni.</p>
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit meziroční porovnání":"Načíst meziroční porovnání"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Porovnání se nepodařilo načíst.</p>:null}
  {result?<><label className="block text-xs font-semibold">Poskytovatel meziročního porovnání
    <select aria-label="Poskytovatel meziročního porovnání" className="finance-field mt-1 block w-full max-w-sm" value={provider??""} onChange={event=>setProvider(event.target.value||null)}>
     <option value="">Všichni poskytovatelé</option>{providers.map(p=><option key={p} value={p}>{providerLabel(p)}</option>)}
    </select></label>
   <ScrollableAnalysisTable label="Tabulka meziročního porovnání"><table className="finance-data-table w-full min-w-[690px] text-left">
    <thead><tr><th>Příjem</th>{result.windows.map(w=><th key={w.period}>{w.from} až {w.through}</th>)}<th>Rozdíl známých částek</th><th>Změna v %</th></tr></thead>
    <tbody>{comparison.map(row=><tr key={row.bucket} data-income-ytd={row.bucket}>
     <td className="font-semibold">{row.bucket==="dividend"?"Dividendy":"Úroky a evidované výnosy"}</td>
     {[row.previous,row.current].map((a,i)=><td key={i} className="tabular-nums">{money(a.valueCzk)}<p className="text-xs text-[var(--muted)]">{a.knownCount+a.missingCount} záznamů · {a.missingCount} bez použitelné Kč částky</p><p className="text-xs text-[var(--muted)]">{a.providers.map(providerLabel).join(", ")||"Bez evidence"}</p></td>)}
     <td data-income-ytd-delta="" className="tabular-nums">{signed(row.deltaCzk)}{row.unassignedDateCount>0?<p data-income-ytd-unassigned={row.unassignedDateCount} className="text-xs text-[var(--warning)]">{row.unassignedDateCount} nezařaditelných dat; období nelze určit.</p>:null}</td>
     <td className="tabular-nums">{row.growthPct===null?"Nedoloženo":(row.growthPct>0?"+":"")+row.growthPct.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %"}</td>
    </tr>)}</tbody>
   </table></ScrollableAnalysisTable>
   <p className="text-xs leading-5 text-[var(--muted)]">Změnu počítáme jen při shodě poskytovatelů s evidencí, dostupných částkách v obou obdobích a bez známých chybějících Kč hodnot či nezařaditelných dat příslušného typu příjmů. Procento vyžaduje kladný loňský základ a nezápornou letošní částku. Úplnost importu a stejná množina účtů nejsou potvrzeny. Jde o změnu evidovaných toků, ne o investiční výnos, čistý příjem ani předpověď.</p>
  </>:null}
 </section>;
}
