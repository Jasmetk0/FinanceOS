"use client";
import {useEffect,useRef,useState} from "react";
import {HistoricalAllocation} from "@/components/historical-allocation";
import type {HistoricalInstrumentRow} from "@/lib/server/historical-instrument-evidence";
const fmt=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:10});
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
export function HistoricalInstrumentEvidence({date}:{date:string}){
 const [rows,setRows]=useState<HistoricalInstrumentRow[]|null>(null);
 const [status,setStatus]=useState<"idle"|"loading"|"error"|"ready">("idle");
 const [limit,setLimit]=useState(30);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function load(){
   pending.current?.abort();
   const controller=new AbortController();pending.current=controller;
   setStatus("loading");setRows(null);setLimit(30);
   try{
     const response=await fetch("/api/history/instruments?date="+encodeURIComponent(date),{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Evidence unavailable");
     const data=await response.json();
     if(data.date!==date||!Array.isArray(data.rows))throw Error("Wrong evidence date");
     if(!controller.signal.aborted){setRows(data.rows);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 return <section aria-label="Historická evidence instrumentů" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="font-semibold">Historická evidence instrumentů</h3>
   <p className="text-xs leading-5 text-[var(--muted)]">Akcie, ETF a kryptoměny z evidovaných nákupů a prodejů do {date} včetně (datum v uloženém záznamu). Čistý součet obchodů není potvrzený stav pozice: počáteční množství, splity, převody nebo chybějící historie mohou výsledek změnit. Doplňkové záznamy se nezapočítávají; neověřené obchody, neplatná metadata a neurčitelné datum brání ocenění dotčeného instrumentu. Hotovost ani P2P nejsou zahrnuty.</p>
   <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":rows?"Obnovit evidenci":"Načíst historické instrumenty"}</button>
   {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Načtení se nepodařilo. Zkus to znovu.</p>:null}
   {rows?<><p role="status" className="text-xs text-[var(--muted)]">{rows.length} instrumentů s evidencí; {rows.filter(r=>r.estimatedValueCzk!==null).length} s orientačním oceněním. Bez vah celého portfolia.</p>
   <HistoricalAllocation rows={rows} date={date}/>
   {rows.length?<div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[780px] text-left">
    <thead><tr><th>Instrument</th><th>Nákupy / prodeje</th><th>Čisté množství obchodů</th><th>Close v Kč v daný den</th><th>Orientační hodnota</th><th>Omezení evidence</th></tr></thead>
    <tbody>{rows.slice(0,limit).map(r=><tr key={r.assetId} data-historical-instrument={r.assetId}>
     <td><p className="font-semibold">{r.symbol}</p><p className="text-xs text-[var(--muted)]">{r.name} · {r.assetClass}</p></td>
     <td>{r.buyCount} / {r.sellCount}</td><td>{fmt(r.netTradeQuantity)}</td><td>{money(r.exactCloseCzk)}</td><td>{money(r.estimatedValueCzk)}</td>
     <td className="text-xs text-[var(--muted)]">{[r.missingQuantityCount?r.missingQuantityCount+" obchodů bez platného množství":"",r.otherQuantityEvents?r.otherQuantityEvents+" dalších nebo neověřených změn množství":"",r.netTradeQuantity!==null&&r.netTradeQuantity<=0?"Nejde o kladnou pozici":"",r.exactCloseCzk===null?"Bez ceny ve zvolený den":""].filter(Boolean).join(" · ")||"Úplnost historie nepotvrzena"}</td>
    </tr>)}</tbody>
   </table></div>:<p className="text-sm text-[var(--muted)]">K tomuto datu není dostupná evidence obchodů nebo změn množství v podporovaných třídách.</p>}
   {rows.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+30)}>Zobrazit další instrumenty</button>:null}</>:null}
 </section>;
}
