"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useEffect,useRef,useState} from "react";
import type {readTrading212CashAudit} from "@/lib/server/trading212-cash-audit";
type Result=ReturnType<typeof readTrading212CashAudit>;
const labels={wallet_match:"Shoda s peněženkou (velikost a měna)",wallet_conflict:"Nesoulad s peněženkou",order_value_only:"Jen hodnota objednávky",trade_value_only:"Jen hodnota plnění",unresolved:"Nedoložený zdroj",nontrade:"Korporátní nebo jiné plnění"};
const fmt=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:8});
const val=(v:{amount:number;currency:string}|null)=>v?fmt(v.amount)+" "+v.currency:"Nedoloženo";
export function Trading212CashAudit({years,asOf}:{years:number[];asOf:string}){
 const options=[...new Set([Number(asOf.slice(0,4)),...years.filter(y=>y>=1900&&y<=Number(asOf.slice(0,4)))])].sort((a,b)=>b-a);
 const [year,setYear]=useState(options[0]);
 return <section aria-label="Audit částek Trading 212" className="space-y-3">
 <p className="text-xs leading-5 text-[var(--muted)]">Rozlišuje zdrojovou hodnotu peněženky, hodnotu celé objednávky a množství × cenu plnění. Shoda potvrzuje pouze velikost a měnu uložené částky a její směr podle strany obchodu, ne skutečné vypořádání nebo daňový kurz. Audit nemění transakce ani neodvozuje poplatky z rozdílu měn.</p>
 <label className="block text-xs font-semibold">Rok auditu<select aria-label="Rok auditu" className="finance-field mt-1 block w-full max-w-sm" value={year} onChange={e=>setYear(Number(e.target.value))}>{options.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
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
   try{const response=await fetch("/api/reports/trading212-cash-audit?year="+year,{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error();const body=await response.json();if(body.year!==year||!Array.isArray(body.details))throw Error();
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 return <div className="space-y-3">
 <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit audit částek":"Načíst audit částek"}</button>
 {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Audit se nepodařilo načíst.</p>:null}
 {result?<><p data-t212-cash-audit-count="" className="text-sm">{result.count} evidovaných obchodních záznamů · {result.missingCzk} bez použitelné Kč částky</p>
 <div className="grid gap-2 sm:grid-cols-3">{(Object.keys(labels) as (keyof typeof labels)[]).map(k=><div key={k} className="rounded-lg bg-[var(--panel-soft)] p-3"><p className="text-xs text-[var(--muted)]">{labels[k]}</p><p data-t212-cash-status={k} className="font-semibold tabular-nums">{result.counts[k]}</p></div>)}</div>
 {result.details.length?<ScrollableAnalysisTable label="Tabulka auditu Trading 212"><table className="finance-data-table w-full min-w-[900px] text-left"><thead><tr><th>Datum / instrument</th><th>Evidence</th><th>Peněženka (zdrojové znaménko)</th><th>Objednávka</th><th>Plnění × cena</th><th>Stav</th></tr></thead><tbody>
 {result.details.slice(0,limit).map(d=><tr key={d.id} data-t212-cash-row={d.id}><td>{d.date} · {d.symbol??"?"}<p className="text-xs text-[var(--muted)]">{d.kind} · {d.id}</p></td><td>{fmt(d.recorded.amount)} {d.recorded.currency}<p>{fmt(d.recorded.amountCzk)} Kč</p></td><td>{val(d.walletValue)}</td><td>{val(d.orderAmount)}</td><td>{val(d.gross)}</td><td>{labels[d.status]}</td></tr>)}
 </tbody></table></ScrollableAnalysisTable>:<p className="text-xs text-[var(--muted)]">Žádné obchodní záznamy v rozsahu auditu.</p>}
 {result.details.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+20)}>Zobrazit další záznamy auditu</button>:null}
 {result.truncated?<p className="text-xs text-[var(--muted)]">Detail omezen na 100 záznamů; souhrn zahrnuje všechny.</p>:null}
 <p className="text-xs text-[var(--warning)]">Hodnota objednávky může zahrnovat více plnění. Chybějící údaje nejsou potvrzenou nulou. Neověřené obchody blokují úplnost nové denní rekonstrukce; již uložené snapshoty se tímto auditem nemění.</p>
 </>:null}
 </div>;
}
