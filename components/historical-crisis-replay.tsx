"use client";
import {useMemo,useState} from "react";
import type {MarketIndexRow} from "@/lib/server/market-index-history";
import {HISTORICAL_WINDOWS,replayHistoricalIndex} from "@/lib/shared/historical-index-replay";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function HistoricalCrisisReplay({rows,asOf,czk=false}:{rows:MarketIndexRow[];asOf:string;czk?:boolean}){
 const [open,setOpen]=useState(czk),[selected,setSelected]=useState(""),[start,setStart]=useState<string>(HISTORICAL_WINDOWS[0].start),[end,setEnd]=useState<string>(HISTORICAL_WINDOWS[0].end),[capital,setCapital]=useState("10000"),[monthly,setMonthly]=useState("0");
 const row=rows.find(r=>r.id===selected)??rows[0];
 const data=useMemo(()=>{
   if(!open||!row)return {result:null,error:""};
   try{return {result:replayHistoricalIndex(row.points,start,end,asOf,capital.trim()?Number(capital):NaN,monthly.trim()?Number(monthly):NaN),error:""};}
   catch(e){return {result:null,error:e instanceof Error?e.message:String(e)};}
 },[open,row,start,end,asOf,capital,monthly]);
 const d=data.result,fmt=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" "+(row?.currency??"");
 const maximum=d?Math.max(1,...d.points.map(p=>Math.max(p.value,p.noFlow))):1;
 const x=(date:string)=>70+(Date.parse(date)-Date.parse(d!.start))/(Date.parse(d!.end)-Date.parse(d!.start))*680;
 const y=(v:number)=>180-160*v/maximum;
 return <section id="historical-crisis" className="finance-surface scroll-mt-24 space-y-3 p-4 sm:p-5" data-historical-crisis>
   <div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-base font-semibold">Historické krizové přehrávání</h2><p className="text-xs text-[var(--muted)]">Skutečné historické indexové body, hypotetické peněžní toky.</p></div><button type="button" className="finance-action" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Skrýt":"Otevřít simulaci"}</button></div>
   {open?<div className="space-y-3">
    <div className="flex flex-wrap gap-2">{HISTORICAL_WINDOWS.map(w=><button type="button" key={w.id} className={"finance-action "+(start===w.start&&end===w.end?"finance-action-primary":"")} onClick={()=>{setStart(w.start);setEnd(w.end);}}>{w.label}</button>)}</div>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      <label className="text-xs">Index<select aria-label="Index historické simulace" value={row?.id??""} onChange={e=>setSelected(e.target.value)} className="finance-field mt-1 h-10 w-full">{rows.map(r=><option key={r.id} value={r.id}>{r.name} ({r.currency})</option>)}</select></label>
      <label className="text-xs">Od<input type="date" value={start} onChange={e=>setStart(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
      <label className="text-xs">Do<input type="date" value={end} max={asOf} onChange={e=>setEnd(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
      <label className="text-xs">Kapitál ({row?.currency??"—"})<input type="number" min="0" value={capital} onChange={e=>setCapital(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
      <label className="text-xs">Měsíční tok ± ({row?.currency??"—"})<input type="number" value={monthly} onChange={e=>setMonthly(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
    </div>
    {row?<p className="text-xs text-[var(--muted)]">{row.source} · {row.ticker} · {row.currency} · {row.basis==="price"?"cenový index bez dividend":"performance index"} · uložená historie {row.points[0]?.date??"—"} až {row.points.at(-1)?.date??"—"} · aktualizace {row.lastUpdated??"—"}</p>:null}
    {row?.warning?<p className="text-xs text-[var(--warning)]">{row.warning}</p>:null}
    {!d?<p role="status" className="text-xs text-[var(--warning)]">{data.error||"Historie není dostupná."}</p>:<>
     <p className="text-xs text-[var(--muted)]">Skutečné krajní obchodní dny {d.start} – {d.end} · {d.points.length} bodů · {d.flowCount} měsíčních toků</p>
     <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{([["Konečná hodnota",fmt(d.final)],["Čistý výsledek po tocích",fmt(d.profit)],["Výnos indexu bez toků",pct(d.risk.returnPct)],["Max. propad indexu",pct(d.risk.maxDrawdownPct)],["Nové vklady",fmt(d.deposits)],["Vyplaceno",fmt(d.withdrawn)],["Neuhrazené výběry",fmt(d.shortfall)],["První nedostatek",d.firstShortfallDate??"—"]] as const).map(([label,v])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{v}</p></div>)}</div>
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)] p-3">
       <svg viewBox="0 0 770 212" className="block min-w-[420px] w-full" role="img" aria-label="Historická hodnota hypotetické investice s peněžními toky a bez nich">
        {[0,.25,.5,.75,1].map(f=><g key={f}><line x1="70" x2="750" y1={y(maximum*f)} y2={y(maximum*f)} stroke="currentColor" opacity=".12"/><text x="64" y={y(maximum*f)+4} fontSize="10" textAnchor="end" fill="currentColor">{(maximum*f).toLocaleString("cs-CZ",{notation:"compact"})}</text></g>)}
        <polyline points={d.points.map(p=>x(p.date)+","+y(p.noFlow)).join(" ")} fill="none" stroke="#73c5ff" strokeDasharray="5 4" strokeWidth="2"/>
        <polyline points={d.points.map(p=>x(p.date)+","+y(p.value)).join(" ")} fill="none" stroke="#7be6bc" strokeWidth="2.5"/>
        {d.points.filter(p=>p.added>0||p.paid>0||p.missing>0).map(p=><circle key={p.date} cx={x(p.date)} cy={y(p.value)} r="3" fill={p.missing>0?"#f4c47c":"#7be6bc"}><title>{p.date}: vklad {fmt(p.added)}, výběr {fmt(p.paid)}, nedostatek {fmt(p.missing)}</title></circle>)}
        <text x="70" y="202" fill="currentColor" fontSize="10">{d.start}</text><text x="750" y="202" textAnchor="end" fill="currentColor" fontSize="10">{d.end}</text>
       </svg>
       <p className="text-xs text-[var(--muted)]"><span className="text-[#7be6bc]">━━</span> S toky · <span className="text-[#73c5ff]">┄┄</span> bez toků · body označují měsíční tok</p>
     </div>
     <p className="text-xs text-[var(--muted)]">Vrchol propadu {d.risk.peakDate??"—"} · dno {d.risk.troughDate??"—"} · návrat na vrchol v období {d.risk.recoveredAt??"—"}</p>
    </>}
    <p className="text-xs leading-5 text-[var(--muted)]">{czk?"Vše je v CZK, historický měnový efekt je zahrnut v úrovni indexu.":"Vše je v původní měně indexu, nikoli v CZK."} Nákup na prvním dostupném závěru, další měsíční tok na prvním zaznamenaném závěru následujících kalendářních měsíců. Kladné číslo je vklad, záporné výběr. Tolerance okrajů nejvýše 7 kalendářních dní; delší mezery simulaci blokují. Kratší mezery mohou skrývat chybějící obchodní dny. Bez dnešního rozpracovaného kurzu, daní, poplatků, {czk?"měnového spreadu":"měnového přepočtu"}, inflace a dodatečných dividend. Index není přímo obchodovatelný. Přednastavená období nejsou přesná data vrcholu a dna. Historie maximálně 10 let a starší cache nemusí pokrýt všechna období.</p>
   </div>:null}
 </section>;
}
