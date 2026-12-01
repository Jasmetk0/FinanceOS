"use client";
import {useMemo,useState,useSyncExternalStore} from "react";
import {readMask,serverMask,subscribeMask} from "@/lib/shared/workspace-mask";
import {filterMaskedInstruments,type MaskedInstrument} from "@/lib/shared/masked-instruments";
const PAGE=30;
export function MaskedInstrumentDirectory({instruments}:{instruments:MaskedInstrument[]}){
 const masked=useSyncExternalStore(subscribeMask,readMask,serverMask);
 const [query,setQuery]=useState("");
 const [assetClass,setAssetClass]=useState("all");
 const [limit,setLimit]=useState(PAGE);
 const classes=useMemo(()=>[...new Set(instruments.map(row=>row.assetClass))].sort(),[instruments]);
 const filtered=useMemo(()=>filterMaskedInstruments(instruments,query,assetClass),[instruments,query,assetClass]);
 if(!masked)return null;
 return <section aria-label="Maskovaný seznam instrumentů" className="finance-surface p-4 sm:p-5">
  <h2 className="text-base font-semibold">Investice · maskovaný seznam</h2>
  <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Pouze názvy, tickery a třídy aktiv; identita držených instrumentů zůstává viditelná. Řazení je abecední. Detaily pozic, finanční filtry a rozpočty jsou zakryté.</p>
  <div className="mt-4 grid gap-3 sm:grid-cols-2">
   <label className="text-xs">Hledat instrument
    <input type="search" value={query} onChange={event=>{setQuery(event.target.value);setLimit(PAGE);}} className="finance-field mt-1 w-full" placeholder="Ticker nebo název"/>
   </label>
   <label className="text-xs">Třída instrumentu
    <select value={assetClass} onChange={event=>{setAssetClass(event.target.value);setLimit(PAGE);}} className="finance-field mt-1 w-full">
     <option value="all">Všechny třídy</option>{classes.map(value=><option key={value} value={value}>{value}</option>)}
    </select>
   </label>
  </div>
  <div className="mt-4 divide-y divide-[var(--border)]" data-masked-instrument-results="">
   {filtered.slice(0,limit).map(row=><div key={row.assetId} className="flex items-start justify-between gap-3 py-3">
    <div className="min-w-0"><p className="break-words text-sm font-semibold">{row.symbol}</p><p className="mt-1 break-words text-xs text-[var(--muted)]">{row.name}</p></div>
    <span className="shrink-0 rounded-lg border border-[var(--border)] px-2 py-1 text-xs">{row.assetClass}</span>
   </div>)}
   {!filtered.length?<p className="py-4 text-sm text-[var(--muted)]">Žádný odpovídající instrument.</p>:null}
  </div>
  {filtered.length>limit?<button type="button" className="finance-action mt-3" onClick={()=>setLimit(n=>n+PAGE)}>Zobrazit další instrumenty</button>:null}
 </section>;
}
