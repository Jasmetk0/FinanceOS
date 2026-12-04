"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import type {DailyIncomeEvidence,UnassignedIncomeDate} from "@/lib/server/monthly-income-evidence";
import {buildIncomeCalendar,incomeCalendarWindow} from "@/lib/shared/income-calendar";
import {parseIncomeCalendarResponse} from "@/lib/shared/income-response";
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const weekdays=["Po","Út","St","Čt","Pá","So","Ne"];
export function IncomeCalendarExplorer({asOf,months,provider}:{asOf:string;months:string[];provider:string|null}){
 const [month,setMonth]=useState(months.at(-1)??asOf.slice(0,7));
 return <section aria-label="Historický dividendový kalendář" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="font-semibold">Historický dividendový kalendář</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Evidované dividendy a úroky podle uloženého data transakce, nikoli ex-dividend nebo očekávaného termínu výplaty. Stejný filtr poskytovatele jako měsíční přehled. Novější import může změnit evidenci.</p>
  <label className="block text-xs font-semibold">Měsíc kalendáře
   <select aria-label="Měsíc kalendáře" className="finance-field mt-1 block w-full max-w-sm" value={month} onChange={event=>setMonth(event.target.value)}>
    {months.map(m=><option key={m} value={m}>{m}</option>)}
   </select>
  </label>
  <CalendarMonth key={asOf+":"+month} asOf={asOf} month={month} provider={provider}/>
 </section>;
}
function CalendarMonth({asOf,month,provider}:{asOf:string;month:string;provider:string|null}){
 const [rows,setRows]=useState<DailyIncomeEvidence[]|null>(null);
 const [unassignedDates,setUnassignedDates]=useState<UnassignedIncomeDate[]>([]);
 const unassignedCount=unassignedDates.filter(r=>provider===null||r.provider===provider).reduce((sum,r)=>sum+r.count,0);
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [selected,setSelected]=useState<string|null>(null);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 const window=useMemo(()=>incomeCalendarWindow(month,asOf),[month,asOf]);
 const days=useMemo(()=>window?buildIncomeCalendar(window,rows??[],provider):[],[window,rows,provider]);
 const day=days.find(d=>d.date===selected);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   setStatus("loading");setRows(null);setUnassignedDates([]);setSelected(null);
   try{
     const response=await fetch("/api/reports/income-calendar?asOf="+encodeURIComponent(asOf)+"&month="+encodeURIComponent(month),{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=parseIncomeCalendarResponse(await response.json(),asOf,month);
     if(!body)throw Error("Invalid evidence");
     if(!controller.signal.aborted){setRows(body.rows);setUnassignedDates(body.unassignedDates);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 if(!window)return null;
 return <div className="space-y-3">
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":rows?"Obnovit kalendář":"Načíst kalendář"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Kalendář se nepodařilo načíst.</p>:null}
  {rows?<>{unassignedCount>0?<p role="status" data-income-calendar-unassigned={unassignedCount} className="text-xs text-[var(--warning)]">{unassignedCount} dividendových nebo úrokových záznamů nemá platné datum; nelze je umístit do kalendáře ani určit jejich měsíc.</p>:null}<div className="grid grid-cols-7 gap-1" role="group" aria-label="Dny měsíce">
   {weekdays.map(d=><span key={d} className="text-center text-xs text-[var(--muted)]">{d}</span>)}
   {Array.from({length:window.leading},(_,i)=><span key={"blank"+i} aria-hidden="true"/>)}
   {days.map(d=><button type="button" key={d.date} data-income-calendar-day={d.date} data-income-calendar-count={d.count} disabled={d.future} aria-pressed={selected===d.date} aria-label={d.date+(d.future?", budoucí den":d.count?", "+d.count+" záznamů":", bez evidence")} onClick={()=>setSelected(d.date)}
    className="min-w-0 min-h-12 rounded-lg border border-[var(--border)] px-0.5 py-1 text-center text-xs aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent)]/10 disabled:opacity-30">
    <span className="block font-semibold tabular-nums">{Number(d.date.slice(-2))}</span>
    <span className="flex min-h-3 items-center justify-center gap-1">
     {d.dividend.knownCount+d.dividend.missingCount>0?<span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--accent)]"/>:null}
     {d.interest.knownCount+d.interest.missingCount>0?<span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--blue)]"/>:null}
     {d.dividend.missingCount+d.interest.missingCount>0?<span aria-hidden="true" className="text-[var(--warning)]">!</span>:null}
    </span>
   </button>)}
  </div>
  <p className="text-xs text-[var(--muted)]">Zelená: dividendy · modrá: úroky · ! chybějící Kč částka. Prázdný den znamená bez záznamu, ne potvrzenou nulu. Budoucí dny nelze vybrat.</p>
  {day?<div aria-label="Detail dne" className="rounded-lg border border-[var(--border)] p-3 text-xs leading-5">
   <p className="font-semibold">{day.date} · {day.count} záznamů</p>
   <p>Dividendy: <strong data-income-calendar-dividend="">{money(day.dividendCzk)}</strong> · {day.dividend.missingCount} bez použitelné Kč částky</p>
   <p>Úroky: <strong>{money(day.interestCzk)}</strong> · {day.interest.missingCount} bez použitelné Kč částky</p>
  </div>:<p className="text-xs text-[var(--muted)]">Vyber den pro známé částky a počty záznamů.</p>}
  </>:null}
 </div>;
}
