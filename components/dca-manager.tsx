"use client";

import {useMemo,useState,useSyncExternalStore} from "react";
import {dcaCalendar,normalizeDcaPhases,parseDcaPhases,readDcaPhases,serverDcaPhases,subscribeDcaPhases,saveDcaPhases,type DcaEvidence,type DcaFrequency} from "@/lib/shared/dca-calendar";

const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
const frequencyLabels:Record<DcaFrequency,string>={daily:"Každý kalendářní den",weekly:"Každých 7 dní",monthly:"Každý měsíc"};
export function DcaManager({evidence}:{evidence:DcaEvidence}){
 const raw=useSyncExternalStore(subscribeDcaPhases,readDcaPhases,serverDcaPhases);
 const phases=useMemo(()=>parseDcaPhases(raw),[raw]);
 const assets=useMemo(()=>{
   const map=new Map(evidence.assets.map(a=>[a.assetId,a.label]));
   for(const p of phases)if(!map.has(p.assetId))map.set(p.assetId,p.label+" · mimo aktuální evidenci");
   return [...map.entries()];
 },[evidence.assets,phases]);
 const [selected,setSelected]=useState("");
 const [year,setYear]=useState(Number(evidence.asOf.slice(0,4)));
 const [start,setStart]=useState(evidence.asOf);
 const [frequency,setFrequency]=useState<DcaFrequency>("daily");
 const [amount,setAmount]=useState("");
 const [message,setMessage]=useState("");
 const selectedPhases=phases.filter(p=>p.assetId===selected);
 const assetLabel=assets.find(([id])=>id===selected)?.[1];
 const numeric=amount.trim()===""?NaN:Number(amount.replace(",","."));
 const candidate=normalizeDcaPhases([{assetId:selected,label:assetLabel,start,frequency,amountCzk:numeric}])[0];
 const calendar=useMemo(()=>selected?dcaCalendar(phases,selected,year,evidence.asOf,evidence.months):[],[phases,selected,year,evidence]);
 const total=calendar.reduce((s,r)=>s+r.plannedCzk,0);
 const due=calendar.reduce((s,r)=>s+r.dueCzk,0);
 const recorded=calendar.some(r=>r.recordedCzk!==null)?calendar.reduce((s,r)=>s+(r.recordedCzk??0),0):null;
 const missing=calendar.reduce((s,r)=>s+r.unpricedCount,0);
 return <div className="space-y-4" data-dca-manager>
   <p className="text-xs leading-5 text-[var(--muted)]">Vytvoř plán pro konkrétní evidovaný instrument. Nová fáze platí od zadaného dne a ukončí předchozí fázi stejného instrumentu. Částka 0 Kč znamená pozastavení. Plán je kalendářní, ne burzovní, a nespouští žádné obchody.</p>
   <form className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_155px_minmax(0,1fr)_130px_auto] xl:items-end" onSubmit={event=>{
     event.preventDefault();if(!candidate||!assetLabel)return;
     const existing=phases.some(p=>p.assetId===selected&&p.start===start);
     if(!existing&&phases.length>=500){setMessage("Dosažen limit 500 fází.");return;}
     saveDcaPhases([...phases.filter(p=>p.assetId!==selected||p.start!==start),candidate]);setMessage("Fáze uložena.");
   }}>
     <label className="min-w-0 text-xs">Instrument
       <select value={selected} onChange={e=>{setSelected(e.target.value);setMessage("");}} className="finance-field mt-1 h-10 w-full">
         <option value="">Vyber instrument</option>{assets.map(([id,label])=><option key={id} value={id}>{label}</option>)}
       </select>
     </label>
     <label className="text-xs">Platí od<input type="date" min="1900-01-01" max="2200-12-31" value={start} onChange={e=>setStart(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
     <label className="min-w-0 text-xs">Frekvence<select value={frequency} onChange={e=>setFrequency(e.target.value as DcaFrequency)} className="finance-field mt-1 h-10 w-full">
       {Object.entries(frequencyLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
     </select></label>
     <label className="text-xs">Částka (Kč)<input value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)} placeholder="250" className="finance-field mt-1 h-10 w-full"/></label>
     <button type="submit" disabled={!candidate||!assetLabel} className="finance-action finance-action-primary disabled:opacity-40">Uložit fázi</button>
   </form>
   <p role="status" className="text-xs text-[var(--muted)]">{message}</p>
   {selected?<>
     <div className="rounded-xl border border-[var(--border)] p-3">
       <p className="text-sm font-semibold">Časová osa plánu</p>
       {selectedPhases.length?<div className="mt-2 divide-y divide-[var(--border)]">
         {selectedPhases.map(p=><div key={p.start} className="flex flex-wrap items-center justify-between gap-2 py-2">
           <div><p className="text-sm font-semibold">{p.start} · {p.amountCzk===0?"Pozastaveno":money(p.amountCzk)}</p><p className="text-xs text-[var(--muted)]">{frequencyLabels[p.frequency]}</p></div>
           <div className="flex gap-2"><button type="button" className="finance-action" aria-label={"Upravit fázi "+p.start} onClick={()=>{setStart(p.start);setAmount(String(p.amountCzk));setFrequency(p.frequency);}}>Upravit</button>
             <button type="button" className="finance-action" aria-label={"Odstranit fázi "+p.start} onClick={()=>saveDcaPhases(phases.filter(x=>x.assetId!==selected||x.start!==p.start))}>Odstranit</button></div>
         </div>)}
       </div>:<p className="mt-2 text-xs text-[var(--muted)]">Zatím žádné fáze tohoto instrumentu.</p>}
     </div>
     <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Roční kalendář</p>
       <label className="flex items-center gap-2 text-xs">Rok<select value={year} onChange={e=>setYear(Number(e.target.value))} className="finance-field h-9">
         {Array.from({length:evidence.lastYear-evidence.firstYear+1},(_,i)=>evidence.firstYear+i).map(y=><option key={y}>{y}</option>)}
       </select></label></div>
     <div className="grid gap-2 sm:grid-cols-3">
       {[[ "Plán za celý rok",total],["Plán do "+evidence.asOf,due],["Evidované nákupy",recorded]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value as number|null)}</p></div>)}
     </div>
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
       <table className="finance-data-table w-full min-w-[690px] text-left"><thead><tr><th>Měsíc</th><th className="text-right">Celý plán</th><th className="text-right">Plán do data</th><th className="text-right">Evidované nákupy</th><th className="text-right">Rozdíl dle evidence</th><th>Chybí částka</th></tr></thead>
         <tbody>{calendar.map(r=><tr key={r.month}><td>{r.month}</td><td className="text-right tabular-nums">{money(r.plannedCzk)}</td><td className="text-right tabular-nums">{money(r.dueCzk)}</td><td className="text-right tabular-nums">{money(r.recordedCzk)}</td><td className="text-right tabular-nums">{money(r.differenceCzk)}</td><td>{r.unpricedCount}</td></tr>)}</tbody>
       </table>
     </div>
     <p className="text-xs leading-5 text-[var(--muted)]">Kalendář používá UTC. U měsíčního plánu je den první fáze kotvou, v kratším měsíci se použije poslední den. Evidované nákupy zahrnují všechny nákupy stejného instrumentu v daném měsíci do {evidence.asOf}, nikoli jen prokazatelné DCA obchody. Prodeje se neodečítají. {missing} nákupů ve zvoleném roce nemá použitelnou částku; {evidence.unassignedOrUndatedCount} nepřiřazených nebo nedatovaných nákupů v rozsahu evidence nelze přiřadit. „—“ neznamená nulu. Rozdíl není doporučení ani potvrzení splnění při neúplné historii.</p>
   </>:<p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted)]">Vyber instrument, abys viděl jeho plán a evidenci nákupů.</p>}
   <p className="text-xs text-[var(--muted)]">Fáze jsou uloženy v tomto prohlížeči, odděleně od měsíční cílové alokace. Nezapočítávají se do ní automaticky.</p>
 </div>;
}
