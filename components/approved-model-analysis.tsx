"use client";
import {useState} from "react";
export function ApprovedModelAnalysis({model,handoffText}:{model:string;handoffText:string}){
 const [approved,setApproved]=useState(false);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<{summary:string;evidenceIds:string[]}|null>(null);
 const [error,setError]=useState("");
 async function run(){
   if(!approved||busy)return;
   setApproved(false);setBusy(true);setResult(null);setError("");
   try{
     const r=await fetch("/api/analyst/model-probe?scenario=approved",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({model,confirmed:true,handoff:handoffText})});
     if(r.status===409){setError("Podklad se změnil nebo model pracuje. Obnov report a zkontroluj jej znovu.");return;}
     if(!r.ok)throw Error("Model unavailable");
     const data=await r.json();
     if(data.schema!=="financeos-approved-model-analysis-v1"||data.model!==model||typeof data.summary!=="string"||!Array.isArray(data.evidenceIds))throw Error("Invalid response");
     setResult({summary:data.summary,evidenceIds:data.evidenceIds});
   }catch{setError("Modelová analýza se nezdařila. Ověř lokální konfiguraci.");}
   finally{setBusy(false);}
 }
 return <div className="space-y-2 border-t border-[var(--border)] pt-3" data-approved-model-analysis>
   <p className="text-sm font-semibold">Experimentální analýza lokálním modelem: {model}</p>
   <p className="text-xs leading-5 text-[var(--muted)]">Předá přesně výše zobrazený podklad službě Ollama na 127.0.0.1:11434. Obsahuje osobní finanční informace. FinanceOS nemůže nezávisle ověřit, že lokální služba nepředává data dál. Použij pouze důvěryhodnou offline instalaci s vypnutým cloudem.</p>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/>Souhlasím s jednorázovým předáním zobrazeného podkladu tomuto modelu.</label>
   <button type="button" className="finance-action" disabled={!approved||busy} onClick={()=>void run()}>{busy?"Model analyzuje…":"Analyzovat schválený podklad"}</button>
   {error?<p role="alert" className="text-sm text-[var(--warning)]">{error}</p>:null}
   {result?<div className="rounded-xl border border-[var(--border)] p-3" aria-live="polite"><p className="text-xs font-semibold">Neověřená interpretace modelu</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{result.summary}</p><p className="text-xs text-[var(--muted)]">Odkazy: {result.evidenceIds.join(", ")}. Ověřeny identifikátory, nikoliv pravdivost interpretace.</p></div>:null}
 </div>;
}
