"use client";
import {useState} from "react";
import {LOCAL_ANALYSIS_PERIODS,type LocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
import {parseCapitalActivity} from "@/lib/shared/capital-activity";
const fmt=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
export function CapitalActivity(){
 const [period,setPeriod]=useState<LocalAnalysisPeriod>(3);
 const [report,setReport]=useState<ReturnType<typeof parseCapitalActivity>|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function run(){
   if(busy)return;
   setBusy(true);setError("");setReport(null);
   try{
     const r=await fetch("/api/analyst/capital-activity?months="+period,{cache:"no-store"});
     if(!r.ok)throw Error("Unavailable");
     setReport(parseCapitalActivity(await r.json(),period));
   }catch{setError("Kapitálové toky se nepodařilo sestavit.");}
   finally{setBusy(false);}
 }
 return <section aria-label="Externí kapitálové toky" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="text-sm font-semibold">Externí kapitálové toky</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Evidované externí vklady a výběry investičních účtů podle zaznamenaného data UTC. Interní převody, odměny a nákupy či prodeje se nezapočítávají.</p>
  <label className="block text-xs">Délka období kapitálových toků<select value={period} disabled={busy} onChange={e=>{setPeriod(Number(e.target.value) as LocalAnalysisPeriod);setReport(null);setError("");}} className="finance-field mt-1 h-10 w-full">{LOCAL_ANALYSIS_PERIODS.map(n=><option key={n} value={n}>{n} měsíců</option>)}</select></label>
  <button type="button" className="finance-action" disabled={busy} onClick={()=>void run()}>{busy?"Vyhodnocuji…":"Porovnat kapitálové toky"}</button>
  {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
  {report?<div className="grid gap-3 md:grid-cols-2">{([["Předchozí období",report.scope.from,report.scope.previousTo,report.previous],["Poslední období",report.scope.split,report.scope.recentTo,report.recent]] as const).map(([label,from,to,w])=><div key={label} data-capital-period={label} className="space-y-2 rounded-lg border border-[var(--border)] p-3"><p className="text-sm font-semibold">{label}</p><p className="text-xs">{from} – {to}</p>
   <div className="grid gap-2 sm:grid-cols-2">{([["Vklady",w.deposit],["Výběry",w.withdrawal]] as const).map(([name,value])=><div key={name}><p className="text-xs text-[var(--muted)]">{name} · známá podepsaná částka</p><p className="font-semibold">{fmt(value.knownCount?value.knownCzk:null)}</p><p className="text-xs">{value.count} záznamů · {value.unknownCount} bez použitelné částky · {value.legacyCount} historicky klasifikovaných</p></div>)}</div>
   <p className="text-xs text-[var(--muted)]">Známý čistý tok kapitálu</p><p data-capital-net className="text-xl font-semibold">{fmt(w.knownNet)}</p>
   <p className="text-xs">Neklasifikované možné toky: {w.unclassified}</p>
   {w.hasGaps?<p data-capital-gap className="text-xs text-[var(--warning)]">Část evidence není doložena; známý čistý tok není úplný součet.</p>:null}
  </div>)}</div>:null}
  <p className="text-xs leading-5 text-[var(--muted)]">Kladné znaménko značí přítok, záporné odtok. U Investown a Mintos se zachovávají i opravné zápisy. Historická klasifikace vychází z existujících pravidel výkonnosti; nulový počet neprokazuje úplnost historie. Údaje nejsou výnosem, neukládají se ani neposílají modelu.</p>
 </section>;
}
