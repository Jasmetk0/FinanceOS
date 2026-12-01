"use client";
import {useState} from "react";
import type {LocalAnalysis} from "@/lib/shared/local-analysis";
const labels={observed:"Zjištěno",attention:"Ke kontrole",unavailable:"Nedoloženo"};
export function LocalAnalyst(){
 const [report,setReport]=useState<LocalAnalysis|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 async function run(){
   if(busy)return;
   setBusy(true);setError("");setReport(null);
   try{
     const response=await fetch("/api/analyst/local",{cache:"no-store"});
     if(!response.ok)throw Error("Lokální analýzu se nepodařilo sestavit.");
     const data:LocalAnalysis=await response.json();
     if(data.schema!=="financeos-local-analysis-v1"||!Array.isArray(data.findings))throw Error("Neplatný výsledek analýzy.");
     setReport(data);
   }catch{setError("Lokální analýzu se nepodařilo sestavit.");}
   finally{setBusy(false);}
 }
 return <div className="space-y-3" data-local-analyst>
   <p className="text-xs leading-5 text-[var(--muted)]">Pravidlová kontrola evidovaných finančních údajů. Výpočet probíhá lokálně na vyžádání, bez externího AI modelu, API klíče a přenosu dat mimo aplikaci.</p>
   <button type="button" className="finance-action finance-action-primary" disabled={busy} onClick={()=>void run()}>{busy?"Vyhodnocuji…":"Spustit lokální analýzu"}</button>
   {error?<p role="alert" className="text-sm text-[var(--warning)]">{error}</p>:null}
   {report?<div className="grid gap-3 md:grid-cols-2" aria-live="polite">
     {report.findings.map(f=><div key={f.id} className="rounded-xl border border-[var(--border)] p-3" data-local-finding={f.id}>
       <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{f.title}</p><p className={"text-xs "+(f.status==="attention"?"text-[var(--warning)]":"text-[var(--muted)]")}>{labels[f.status]}</p></div>
       <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{f.detail}</p>
     </div>)}
   </div>:null}
   <p className="text-xs text-[var(--muted)]">Kontrolní hranice koncentrace 25 % je orientační pravidlo, nikoliv investiční limit nebo doporučení. Zjištění vycházejí pouze z evidovaných dat.</p>
 </div>;
}
