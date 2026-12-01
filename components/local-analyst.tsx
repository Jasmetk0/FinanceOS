"use client";
import {useState} from "react";
import {formatLocalAnalysis,type LocalAnalysis} from "@/lib/shared/local-analysis";
const labels={observed:"Zjištěno",attention:"Ke kontrole",unavailable:"Nedoloženo"};
export function LocalAnalyst(){
 const [report,setReport]=useState<LocalAnalysis|null>(null);
 const [receivedAt,setReceivedAt]=useState("");
 const [exportMessage,setExportMessage]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 async function run(){
   if(busy)return;
   setBusy(true);setError("");setReport(null);setExportMessage("");
   try{
     const response=await fetch("/api/analyst/local",{cache:"no-store"});
     if(!response.ok)throw Error("Lokální analýzu se nepodařilo sestavit.");
     const data:LocalAnalysis=await response.json();
     if(data.schema!=="financeos-local-analysis-v1"||!Array.isArray(data.findings))throw Error("Neplatný výsledek analýzy.");
     setReceivedAt(new Date().toISOString());setReport(data);
   }catch{setError("Lokální analýzu se nepodařilo sestavit.");}
   finally{setBusy(false);}
 }
 function download(){
   if(!report||!receivedAt)return;
   let url:string|undefined;
   let anchor:HTMLAnchorElement|undefined;
   try{
     url=URL.createObjectURL(new Blob([formatLocalAnalysis(report,receivedAt)],{type:"text/plain;charset=utf-8"}));
     anchor=document.createElement("a");
     anchor.href=url;anchor.download="financeos-lokalni-analyza-"+receivedAt.slice(0,10)+".txt";
     document.body.append(anchor);anchor.click();
     setExportMessage("Report připraven ke stažení.");
   }catch{setExportMessage("Report se nepodařilo připravit.");}
   finally{anchor?.remove();if(url){const objectUrl=url;window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);}}
 }
 return <div className="space-y-3" data-local-analyst>
   <p className="text-xs leading-5 text-[var(--muted)]">Pravidlová kontrola evidovaných finančních údajů. Výpočet probíhá lokálně na vyžádání, bez externího AI modelu, API klíče a přenosu dat mimo aplikaci.</p>
   <button type="button" className="finance-action finance-action-primary" disabled={busy} onClick={()=>void run()}>{busy?"Vyhodnocuji…":"Spustit lokální analýzu"}</button>
   {report?<div className="flex flex-wrap items-center gap-2"><button type="button" className="finance-action" onClick={download}>Stáhnout lokální report (TXT)</button><p className="text-xs text-[var(--muted)]">Přijato: {receivedAt}</p><p role="status" className="text-xs text-[var(--muted)]">{exportMessage}</p></div>:null}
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
