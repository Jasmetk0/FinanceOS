"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useEffect,useRef,useState} from "react";
import type {readGrossSales} from "@/lib/server/gross-sale-evidence";
type Result=ReturnType<typeof readGrossSales>;
const labels:Record<string,string>={unsupported_provider:"Nepodporovaný zdroj",unknown_instrument:"Neznámý instrument",missing_fill:"Chybí původní plnění",not_trade:"Nejde o explicitní obchodní plnění",inconsistent_fill:"Nesoulad plnění a evidence",unknown_currency:"Nejasná měna",invalid_amount:"Neplatná částka",duplicate_fill:"Duplicitní ID plnění napříč historií"};
const amount=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:8});
export function GrossSaleEvidence({year}:{year:number}){
 const [result,setResult]=useState<Result|null>(null);
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [limit,setLimit]=useState(20);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   setStatus("loading");setResult(null);setLimit(20);
   try{
     const response=await fetch("/api/reports/gross-sale-evidence?year="+year,{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=await response.json();if(body.year!==year||!Array.isArray(body.details)||!Array.isArray(body.currencies)||!Number.isInteger(body.unassignedDateCount)||body.unassignedDateCount<0||!Array.isArray(body.unassignedDatesByProvider))throw Error("Invalid evidence");
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 return <section aria-label="Podklady pro hodnotový test" className="space-y-3 rounded-lg border border-[var(--border)] p-3">
  <h3 className="font-semibold">Podklady pro hodnotový test</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Kandidátní hrubá obchodní hodnota z původního plnění Trading 212: množství × cena, s výslovně uvedenou měnou instrumentu. Není to ověřený hrubý daňový příjem. Nepoužíváme čistý pohyb peněženky, odhadované ceny ani aktuální kurz. Zatím bez daňového přepočtu cizích měn.</p>
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit hrubou evidenci":"Načíst hrubou evidenci"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Evidence se nepodařila načíst.</p>:null}
  {result?<>{result.unassignedDateCount>0?<div role="status" data-gross-sale-unassigned-dates={result.unassignedDateCount} className="rounded-lg border border-[var(--warning)]/30 p-3 text-xs leading-5 text-[var(--warning)]"><p>{result.unassignedDateCount} prodejů nemá platné datum. Nelze určit jejich rok; nejsou zahrnuty do počtů ani částek níže.</p>{result.unassignedDatesByProvider.map(row=><p key={row.provider}>{row.provider}: {row.count}</p>)}</div>:null}<p data-gross-sale-coverage="" className="text-sm">{result.candidateCount} z {result.saleCount} evidovaných prodejů má použitelný kandidátní výpočet · {result.unresolvedCount} nevyřešeno.</p>
   <div className="grid gap-2 sm:grid-cols-3">
    {result.currencies.map(c=><div key={c.currency} className="rounded-lg bg-[var(--panel-soft)] p-3"><p className="text-xs text-[var(--muted)]">{c.currency} · {c.count} plnění</p><p data-gross-currency={c.currency} className="font-semibold tabular-nums">{amount(c.amount)} {c.currency}</p></div>)}
   </div>
   {Object.entries(result.reasons).map(([reason,count])=><p key={reason} className="text-xs text-[var(--warning)]">{labels[reason]??reason}: {count}</p>)}
   {result.details.length?<ScrollableAnalysisTable label="Tabulka hrubých prodejů"><table className="finance-data-table w-full min-w-[690px] text-left"><thead><tr><th>Datum / instrument</th><th>Množství × cena</th><th>Kandidátní hodnota</th><th>Stav</th></tr></thead><tbody>
    {result.details.slice(0,limit).map(d=><tr key={d.id} data-gross-sale={d.id}><td>{d.date} · {d.symbol??"?"}<p className="text-xs text-[var(--muted)]">{d.provider} · {d.id}</p></td><td>{d.candidate?amount(d.candidate.quantity)+" × "+amount(d.candidate.price):"Nedoloženo"}</td><td>{d.candidate?amount(d.candidate.amount)+" "+d.candidate.currency:"Nedoloženo"}</td><td>{d.reason?labels[d.reason]:"Kandidátní výpočet"}</td></tr>)}
   </tbody></table></ScrollableAnalysisTable>:<p className="text-xs text-[var(--muted)]">V podporovaném rozsahu nejsou evidované prodeje.</p>}
   {result.details.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+20)}>Zobrazit další hrubé záznamy</button>:null}
   {result.truncated?<p className="text-xs text-[var(--muted)]">Detail omezen na 100 prodejů, počty a součty zahrnují všechny.</p>:null}
   <p className="text-xs leading-5 text-[var(--warning)]">Hodnotový test nevyhodnocen. Je nutné ověřit měnu a jednotku ceny, úplnost účtů a hrubé příjmy podle příslušné legislativy. Součty různých měn nelze sčítat. Ani plné pokrytí evidovaných prodejů nedokládá úplnost poplatníkových příjmů.</p>
  </>:null}
 </section>;
}
