"use client";

import {useState,useMemo} from "react";
import {instrumentOptions,INSTRUMENT_OPTION_LIMIT} from "@/lib/shared/instrument-options";

export function InstrumentPicker<T extends {assetId:string}>({positions,selected,onSelect,label,placeholder}:{positions:readonly T[];selected:string;onSelect:(id:string)=>void;label:(position:T)=>string;placeholder:string}){
 const [query,setQuery]=useState("");
 const {visible,matchingCount}=useMemo(()=>instrumentOptions(positions,query,selected,label),[positions,query,selected,label]);
 return <div className="min-w-0 space-y-1" data-instrument-picker>
   <label className="block text-xs">Vyhledat instrument
     <input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Ticker, název nebo ID" className="finance-field mt-1 h-10 w-full"/>
   </label>
   <label className="block text-xs">Instrument
     <select value={selected} onChange={event=>onSelect(event.target.value)} className="finance-field mt-1 h-10 w-full">
       <option value="">{placeholder}</option>
       {visible.map(p=><option key={p.assetId} value={p.assetId}>{label(p)}</option>)}
     </select>
   </label>
   <p role="status" className="text-xs text-[var(--muted)]">{matchingCount>INSTRUMENT_OPTION_LIMIT?("Prvních "+INSTRUMENT_OPTION_LIMIT+" z "+matchingCount+" odpovídajících instrumentů. Zpřesni hledání."):matchingCount+" odpovídajících instrumentů."} {selected&&!visible.slice(0,INSTRUMENT_OPTION_LIMIT).some(p=>p.assetId===selected)?"Vybraná položka zůstává dostupná.":null}</p>
 </div>;
}
