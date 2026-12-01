"use client";
import {useEffect,useRef,useState} from "react";
import type {readHistoricalSaleScenarios} from "@/lib/server/historical-sale-scenarios";
type Result=ReturnType<typeof readHistoricalSaleScenarios>;
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
export function HistoricalSaleScenarios({date}:{date:string}){
 const [result,setResult]=useState<Result|null>(null);
 const [selected,setSelected]=useState("");
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   setStatus("loading");setResult(null);setSelected("");
   try{
     const response=await fetch("/api/history/sale-scenarios?date="+encodeURIComponent(date),{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=await response.json();
     if(body.date!==date||!Array.isArray(body.rows)||typeof body.truncated!=="boolean")throw Error("Invalid evidence");
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 const row=result?.rows.find(r=>r.id===selected);
 return <section aria-label="Co kdybych neprodal" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="font-semibold">Co kdybych neprodal?</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Izolovaný scénář jednoho prodeje před {date}. Předpokládá stejné množství až do zvoleného dne, žádné další obchody, splity ani jiné změny množství. Nezahrnuje dividendy, poplatky, daně, úročení hotovosti nebo reinvestici výnosu. Nejde o ušlý zisk ani doporučení.</p>
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit prodeje":"Načíst historické prodeje"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Scénáře se nepodařilo načíst.</p>:null}
  {result?<>{result.truncated?<p className="text-xs text-[var(--muted)]">Zobrazeno pouze 100 nejnovějších prodejů před vybraným dnem.</p>:null}
   {result.rows.length?<label className="block text-xs font-semibold">Vyber prodej
    <select aria-label="Vyber prodej" className="finance-field mt-1 block w-full" value={selected} onChange={event=>setSelected(event.target.value)}>
     <option value="">Vyber evidovaný prodej</option>
     {result.rows.map(r=><option key={r.id} value={r.id}>{r.saleDate} · {r.symbol} · {r.name} · {r.quantity??"?"} ks · {money(r.recordedAmountCzk)} · {r.id}</option>)}
    </select>
   </label>:<p className="text-xs text-[var(--muted)]">Před tímto datem nejsou evidovány žádné podporované prodeje.</p>}
  </>:null}
  {row?<div className="grid gap-3 sm:grid-cols-3">
   {[
     ["amount","Evidovaná částka prodeje",money(row.recordedAmountCzk)],
     ["value","Hypotetická hodnota stejného množství",money(row.hypotheticalValueCzk)],
     ["difference","Rozdíl proti evidované částce",money(row.differenceCzk)],
   ].map(([id,label,value])=><div key={id} className="rounded-lg bg-[var(--panel-soft)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p data-sale-scenario={id} className="mt-1 font-semibold tabular-nums">{value}</p></div>)}
   <p className="text-xs leading-5 text-[var(--muted)] sm:col-span-3">Množství: {row.quantity??"Nedoloženo"} · Importovaný close v Kč přesně k {date}: {money(row.exactCloseCzk)}. Evidovaná částka nemusí mít jednotnou metodiku hrubé/čisté částky; scénář neověřuje korporátní události ani úplnost historie.</p>
  </div>:null}
 </section>;
}
