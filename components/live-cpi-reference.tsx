"use client";

import {useEffect,useRef,useState} from "react";
import {normalizeLiveCpiSource,type LiveCpiSource} from "@/lib/shared/dca-calendar";

type Evidence={status:"fresh"|"retained";rows:LiveCpiSource[];verifiedAt:string;updated:string};
function record(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==="object"&&!Array.isArray(value);
}
function decode(value:unknown,asOf:string):Evidence|null{
  if(!record(value)||(value.status!=="fresh"&&value.status!=="retained")||
     !record(value.data)||value.data.dataset!=="CEN0101H"||value.data.indicator!=="6134J06"||
     value.data.selection!=="CEN0101HT01"||!Array.isArray(value.data.rows)||
     value.data.rows.length<29||value.data.rows.length>100||
     typeof value.verifiedAt!=="string"||typeof value.data.updated!=="string")return null;
  const stamp=Date.parse(value.data.updated);
  if(!Number.isFinite(stamp))return null;
  const updated=new Date(stamp).toISOString(),verifiedAt=value.verifiedAt;
  const rows:LiveCpiSource[]=[];
  for(const [i,row] of value.data.rows.entries()){
    if(!record(row)||row.year!==1997+i||typeof row.ratePct!=="number")return null;
    const source=normalizeLiveCpiSource({kind:"czso-annual-cpi-live",selection:"CEN0101HT01",year:row.year,observedRatePct:row.ratePct,updated,verifiedAt},asOf,row.ratePct);
    if(!source)return null;
    rows.push(source);
  }
  return {status:value.status,rows,verifiedAt,updated};
}
export function LiveCpiReference({asOf,onSelect}:{asOf:string;onSelect:(source:LiveCpiSource)=>void}){
  const [result,setResult]=useState<Evidence|null>(null);
  const [year,setYear]=useState<number|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>{request.current?.abort();request.current=null;},[]);
  const selected=result?.rows.find(row=>row.year===year)??result?.rows.at(-1);
  async function load(refresh:boolean){
    if(request.current)return;
    const controller=new AbortController();request.current=controller;
    setBusy(true);setMessage("");setResult(null);
    try{
      const response=await fetch("/api/reference/czech-annual-cpi",{
        method:refresh?"POST":"GET",cache:"no-store",credentials:"same-origin",signal:controller.signal
      });
      if(!response.ok)throw Error("Request failed");
      const evidence=decode(await response.json(),asOf);
      if(controller.signal.aborted)return;
      if(!evidence){setMessage("Ověřená živá data nejsou dostupná. Vestavěná sada zůstává k dispozici.");return;}
      setResult(evidence);
      setMessage(evidence.status==="fresh"?"Načtena ověřená data.":"Aktualizace není čerstvá; zobrazeny poslední ověřené údaje.");
    }catch{
      if(!controller.signal.aborted)setMessage("Živá data se nepodařilo načíst. Vestavěná sada zůstává k dispozici.");
    }finally{
      if(request.current===controller){request.current=null;setBusy(false);}
    }
  }
  return <div className="space-y-2 rounded-xl border border-[var(--border)] p-3" aria-label="Živá roční inflace ČSÚ" role="region">
    <p className="text-xs font-semibold">Živá referenční sada ČSÚ · DataStat</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="finance-action" disabled={busy} onClick={()=>void load(false)}>Načíst ověřenou cache</button>
      <button type="button" className="finance-action" disabled={busy} onClick={()=>void load(true)}>Aktualizovat z ČSÚ</button>
    </div>
    <p role="status" className="text-xs text-[var(--muted)]">{busy?"Načítám referenční údaje…":message}</p>
    {selected&&result?<div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs">Rok<select aria-label="Rok živé inflace ČSÚ" className="finance-field mt-1 h-9 block" value={selected.year} onChange={e=>setYear(Number(e.target.value))}>
          {[...result.rows].reverse().map(row=><option key={row.year} value={row.year}>{row.year}</option>)}
        </select></label>
        <p className="text-xl tabular-nums font-semibold">{selected.observedRatePct.toLocaleString("cs-CZ",{minimumFractionDigits:1})} %</p>
        <button type="button" className="finance-action" onClick={()=>onSelect(selected)}>Použít živou sazbu do návrhu</button>
      </div>
      <p className="text-xs text-[var(--muted)]">Aktualizace zdroje: {result.updated} · ověřeno: {result.verifiedAt} (UTC)</p>
    </div>:null}
    <p className="text-xs leading-5 text-[var(--muted)]">Aktualizace kontaktuje pouze veřejné API ČSÚ a neposílá údaje o portfoliu. Cache je do restartu aplikace. V Preview je živá aktualizace blokována. Převzetí sazby samo neukládá fázi; uložený původ je lokální záznam, nikoli podepsané potvrzení ČSÚ. <a href="https://data.csu.gov.cz/datastat/info/SADA/CEN0101H" target="_blank" rel="noreferrer" className="underline">Zdroj ↗</a></p>
  </div>;
}
