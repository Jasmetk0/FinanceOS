"use client";
import {useMemo,useState} from "react";
import Link from "next/link";
import {buildCalibrationTransfer,CALIBRATION_SESSION_KEY} from "@/lib/shared/calibration-transfer";
import type {MarketIndexRow} from "@/lib/server/market-index-history";
import {calibrateHistoricalIndices} from "@/lib/shared/historical-index-calibration";
import {indexPeriodStart} from "@/lib/shared/market-index-benchmarks.mjs";
const pct=(v:number|null)=>v===null?"—":v.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const corr=(v:number|null)=>v===null?"—":v.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:3});
export function HistoricalCalibrationPanel({rows,asOf,czk=false}:{rows:MarketIndexRow[];asOf:string;czk?:boolean}){
 const [open,setOpen]=useState(czk),[currency,setCurrency]=useState(""),[period,setPeriod]=useState("5R");
 const currencies=[...new Set(rows.map(r=>r.currency))],active=currencies.includes(currency)?currency:currencies[0];
 const selected=useMemo(()=>rows.filter(r=>r.currency===active),[rows,active]);
 const start=period==="MAX"?indexPeriodStart("MAX",asOf):indexPeriodStart(period,asOf);
 const result=useMemo(()=>{
   if(!open||!selected.length)return {data:null,error:""};
   try{return {data:calibrateHistoricalIndices(selected,start==="0000-01-01"?"1900-01-01":start,asOf),error:""};}
   catch(e){return {data:null,error:e instanceof Error?e.message:String(e)};}
 },[open,selected,start,asOf]);
 const d=result.data;
 const [transfer,setTransfer]=useState<{key:string;error:string}|null>(null);
 const candidate=useMemo(()=>{if(!czk||!d||d.reason)return {value:null,error:""};try{return {value:buildCalibrationTransfer(d,selected),error:""};}catch(e){return {value:null,error:e instanceof Error?e.message:String(e)};}},[czk,d,selected]);
 const transferKey=candidate.value?JSON.stringify(candidate.value):"";
 function prepareTransfer(){if(!candidate.value)return;try{window.sessionStorage.setItem(CALIBRATION_SESSION_KEY,transferKey);setTransfer({key:transferKey,error:""});}catch(e){setTransfer({key:transferKey,error:e instanceof Error?e.message:String(e)});}}
 return <section id="historical-calibration" className="finance-surface scroll-mt-24 space-y-3 p-4 sm:p-5" data-historical-calibration>
  <div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-base font-semibold">Historická kalibrace parametrů</h2><p className="text-xs text-[var(--muted)]">Společné dokončené měsíce · logaritmické výnosy · podklady pro Monte Carlo nastavení.</p></div><button type="button" className="finance-action" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Skrýt":"Otevřít kalibraci"}</button></div>
  {open?<div className="space-y-3">
   <div className="flex flex-wrap gap-2"><label className="text-xs">Měna indexů<select aria-label="Měna historické kalibrace" className="finance-field ml-2" value={active??""} onChange={e=>setCurrency(e.target.value)}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
     <label className="text-xs">Období<select aria-label="Období historické kalibrace" className="finance-field ml-2" value={period} onChange={e=>setPeriod(e.target.value)}>{["3R","5R","MAX"].map(p=><option key={p} value={p}>{p==="MAX"?"Dostupná historie (do 10 let)":p}</option>)}</select></label></div>
   <p className="text-xs text-[var(--muted)]">Zahrnuté řady: {selected.map(r=>r.name).join(" · ")||"—"}. Pro jinou sestavu změň vybrané indexy nahoře. Zdroje: {selected.map(r=>r.name+" · "+r.source+" · "+(r.lastUpdated??"bez aktualizace")).join(" / ")}</p>
   {selected.filter(r=>r.warning).map(r=><p key={r.id} className="text-xs text-[var(--warning)]">{r.name}: {r.warning}</p>)}
   {!d?<p role="status" className="text-xs text-[var(--warning)]">{result.error||"Historie není dostupná."}</p>:<>
    <div className="grid gap-2 sm:grid-cols-3">{([["Úplné společné měsíční intervaly",String(d.count)],["První až poslední použitý kurz",(d.start??"—")+" – "+(d.end??"—")],["Chybějící měsíce mezi společnými závěry",String(d.skippedGaps)]] as const).map(([label,v])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 font-semibold tabular-nums">{v}</p></div>)}</div>
    {d.reason?<p role="status" className="text-xs text-[var(--warning)]">{d.reason}</p>:<>
     <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[620px] text-left"><thead><tr><th>Index / typ</th><th className="text-right">Geometrický výnos p.a.</th><th className="text-right">Lognormální E[R] p.a.</th><th className="text-right">Log-volatilita p.a.</th></tr></thead><tbody>{d.metrics.map(m=><tr key={m.id}><th scope="row">{m.name}<span className="block text-xs font-normal text-[var(--muted)]">{m.basis==="price"?"bez dividend":"performance"}</span></th><td className="text-right">{pct(m.annualGeometricPct)}</td><td className="text-right">{pct(m.annualExpectedPct)}</td><td className="text-right">{pct(m.annualLogVolPct)}</td></tr>)}</tbody></table></div>
     <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[440px] text-left"><thead><tr><th>Korelace log-výnosů</th>{d.metrics.map(m=><th key={m.id} className="text-right">{m.name}</th>)}</tr></thead><tbody>{d.metrics.map((m,i)=><tr key={m.id}><th scope="row">{m.name}</th>{d.correlations[i].map((v,j)=><td key={d.metrics[j].id} className="text-right tabular-nums" style={{backgroundColor:v===null?undefined:v<0?"rgba(244,196,124,"+(Math.abs(v)*.23)+")":"rgba(123,230,188,"+(v*.23)+")"}}>{corr(v)}</td>)}</tr>)}</tbody></table></div>
     {czk?<div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
       <h3 className="text-sm font-semibold">Přenos do víceaktivového Monte Carlo</h3>
       <p className="text-xs text-[var(--muted)]">Přenese historické parametry, společné měsíční výnosy pro bootstrap a jejich původ do této karty prohlížeče. Výchozí rovnoměrné váhy jsou modelová volba, nikoli tvoje alokace. V simulátoru je musíš výslovně načíst. Neodesílá údaje o portfoliu ani nemění investiční plán.</p>
       {candidate.error?<p role="status" className="text-xs text-[var(--warning)]">{candidate.error}</p>:null}
       <button type="button" className="finance-action finance-action-primary" disabled={!candidate.value} onClick={prepareTransfer}>Připravit historickou kalibraci</button>
       {transfer?.key===transferKey?(transfer.error?<p role="alert" className="text-xs text-[var(--warning)]">{transfer.error}</p>:<div className="flex flex-wrap items-center gap-2"><p role="status" className="text-xs">Balíček připraven v této kartě.</p><Link href="/simulator/risk#correlated-retirement" prefetch={false} className="finance-action">Otevřít Monte Carlo ↗</Link></div>):null}
     </div>:null}
     {d.metrics.some(m=>m.annualExpectedPct!==null&&(m.annualExpectedPct<=-100||m.annualExpectedPct>100||(m.annualLogVolPct??0)>150))?<p className="text-xs text-[var(--warning)]">Některé odhady leží mimo podporovaný rozsah Monte Carlo; automaticky je neořezáváme.</p>:null}
    </>}
    <details><summary className="cursor-pointer text-xs">Použité dvojice závěrečných kurzů ({d.count})</summary><div className="mt-1 max-h-40 overflow-auto text-xs tabular-nums">{d.intervals.map(i=><p key={i.end}>{i.start} → {i.end}</p>)}</div></details>
   </>}
   <p className="text-xs leading-5 text-[var(--muted)]">Pouze společné závěry nejvýše 7 kalendářních dní před koncem měsíce; aktuální měsíc je vyřazen celý. Mezi chybějícími měsíci nepočítáme výnos. Geometrický výnos = exp(12 × průměr log-výnosu) − 1, není to CAGR celého období. Lognormální očekávaný výnos = exp(12 × průměr + 6 × výběrový rozptyl) − 1. Volatilita je výběrová směrodatná odchylka log-výnosů × √12; korelace je Pearsonova. Konstantní řada nemá definovanou korelaci. Měsíční intervaly jsou aproximace, zdroje mohou mít různé časy závěru. {czk?"Hodnoty zahrnují historický měnový efekt podle fixingů ČNB; nejsou měnově zajištěné.":"Hodnoty jsou v původní měně, nejsou CZK kalibrací."} Cenové a performance indexy mohou mít odlišné dividendové báze. Minulost nezaručuje budoucnost. {czk?"Přenos vyžaduje výslovnou přípravu a následné načtení v simulátoru.":"Parametry v původní měně nelze automaticky přenést do korunového modelu."} Žádné automatické přepsání plánu.</p>
  </div>:null}
 </section>;
}
