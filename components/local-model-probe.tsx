"use client";
import {useState} from "react";
type Probe={schema:"financeos-local-model-probe-v1";model:string;answer:string}|{schema:"financeos-synthetic-model-analysis-v1";model:string;summary:string;evidenceIds:string[];evidence:{id:string;detail:string}[]};
export function LocalModelProbe(){
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<Probe|null>(null);
 const [error,setError]=useState("");
 async function run(portfolio=false){
   if(busy)return;
   setBusy(true);setResult(null);setError("");
   try{
     const response=await fetch("/api/analyst/model-probe"+(portfolio?"?scenario=portfolio":""),{method:"POST",cache:"no-store"});
     if(response.status===503){setError("Lokální model není povolen nebo nakonfigurován.");return;}
     if(response.status===409){setError("Zkouška modelu již probíhá.");return;}
     if(!response.ok)throw Error("Probe failed");
     const data:Probe=await response.json();
     if(typeof data.model!=="string"||(portfolio?(data.schema!=="financeos-synthetic-model-analysis-v1"||typeof data.summary!=="string"||!Array.isArray(data.evidence)||!Array.isArray(data.evidenceIds)):(data.schema!=="financeos-local-model-probe-v1"||typeof data.answer!=="string")))throw Error("Invalid probe");
     setResult(data);
   }catch{setError("Lokální model neodpověděl platným výsledkem. Ověř instalaci a nastavení.");}
   finally{setBusy(false);}
 }
 return <div className="space-y-3" data-local-model-probe>
   <p className="text-sm leading-6 text-[var(--muted)]">Experimentální spojení s Ollama na 127.0.0.1:11434. Ve výchozím stavu je vypnuté. Tento testovací panel posílá pouze pevně dané fiktivní příklady. Analýza skutečných údajů je oddělená a vyžaduje samostatné povolení a souhlas.</p>
   <p className="rounded-xl border border-[var(--border)] p-3 text-sm">Fiktivní příklad: cílová částka je 100 Kč, naspořeno je 40 Kč. Kolik chybí?</p>
   <button type="button" className="finance-action" disabled={busy} onClick={()=>void run()}>{busy?"Zkouším spojení…":"Vyzkoušet lokální model"}</button>
   <div className="rounded-xl border border-[var(--border)] p-3 space-y-2"><p className="text-sm font-semibold">Fiktivní portfolio</p><p className="text-xs text-[var(--muted)]">Největší pozice: 40 % kladných pozic. Jeden účet má neúplnou evidenci peněžních toků.</p><button type="button" className="finance-action" disabled={busy} onClick={()=>void run(true)}>Vyzkoušet strukturovanou analýzu</button></div>
   {error?<p role="alert" className="text-sm text-[var(--warning)]">{error}</p>:null}
   {result?<div className="rounded-xl border border-[var(--border)] p-3" aria-live="polite">
     <p className="text-xs text-[var(--muted)]">Model: {result.model} · neověřená odpověď modelu</p>
     {result.schema==="financeos-local-model-probe-v1"?<><p className="mt-2 whitespace-pre-wrap break-words text-sm">{result.answer}</p>
     <p className="mt-2 text-xs text-[var(--muted)]">Kontrolní výsledek: 60 Kč. Úspěšné spojení neznamená ověření správnosti modelu.</p></>:<>
     <p className="mt-2 whitespace-pre-wrap break-words text-sm">{result.summary}</p>
     <p className="mt-2 text-xs font-semibold">Citované fiktivní podklady</p>
     {result.evidenceIds.map(id=><p key={id} className="text-xs text-[var(--muted)]">{result.evidence.find(e=>e.id===id)?.detail}</p>)}
     <p className="mt-2 text-xs text-[var(--muted)]">Ověřena struktura a identifikátory podkladů, nikoli pravdivost nebo správná interpretace textu modelu.</p></>}
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Vyžaduje samostatnou instalaci Ollama a již stažený model. Před spuštěním vypni cloudové funkce Ollama (OLLAMA_NO_CLOUD=1) a nastav FINANCEOS_LOCAL_MODEL_ENABLED=1 a FINANCEOS_LOCAL_MODEL na název lokálního modelu. FinanceOS nedokáže nezávisle ověřit, že jiný proces na lokálním portu nekomunikuje s internetem.</p>
 </div>;
}
