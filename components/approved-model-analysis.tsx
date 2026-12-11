"use client";
import {useEffect,useRef,useState} from "react";
import {AiEvidencePanel} from "./ai-evidence-panel";
import {buildEvidenceFallback,parseEvidenceFallback,type EvidenceFallback} from "@/lib/shared/ai-evidence-fallback";
import {parseApprovedModelResponse,type LocalFinding} from "@/lib/shared/local-analysis";
import {inspectFinancialNumberGrounding} from "@/lib/shared/ai-numeric-grounding";
import {inspectFinancialMetricGrounding,inspectFinancialAvailabilityGrounding} from "@/lib/shared/ai-metric-grounding";
export function ApprovedModelAnalysis({model,handoffText,evidence,onResult}:{model:string;handoffText:string;evidence:readonly LocalFinding[];onResult?:(result:{summary:string;evidenceIds:string[]})=>void}){
 const [approved,setApproved]=useState(false);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<{summary:string;evidenceIds:string[]}|null>(null);
 const [error,setError]=useState("");
 const [fallback,setFallback]=useState<EvidenceFallback|null>(null);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 function cancel(){
   const controller=active.current;
   if(!controller)return;
   active.current=null;controller.abort();setBusy(false);setApproved(false);
   setError("Čekání bylo zrušeno. Již předané údaje nelze vzít zpět; model může ještě dokončovat výpočet.");
 }
 async function run(){
   if(!approved||busy||active.current)return;
   const controller=new AbortController();active.current=controller;
   setApproved(false);setBusy(true);setResult(null);setFallback(null);setError("");
   try{
     const payload={model,confirmed:true,handoff:handoffText};
     const options={method:"POST",cache:"no-store" as const,headers:{"Content-Type":"application/json"},signal:controller.signal};
     const authorization=await fetch("/api/analyst/model-probe?scenario=authorize",{...options,body:JSON.stringify(payload)});
     if(active.current!==controller)return;
     if(authorization.status===409){setError("Podklad se změnil nebo model pracuje. Obnov report a zkontroluj jej znovu.");return;}
     if(!authorization.ok)throw Error("Authorization failed");
     const grant=await authorization.json();
     if(active.current!==controller)return;
     if(typeof grant.token!=="string"||!/^[a-f0-9]{64}$/.test(grant.token)||!Number.isFinite(grant.expiresAt))throw Error("Invalid authorization");
     const r=await fetch("/api/analyst/model-probe?scenario=approved",{...options,body:JSON.stringify({...payload,token:grant.token})});
     if(active.current!==controller)return;
     if(r.status===409){setError("Podklad se změnil nebo model pracuje. Obnov report a zkontroluj jej znovu.");return;}
     if(r.status===422){
       const snapshot=parseEvidenceFallback(await r.json(),evidence,JSON.parse(handoffText).receivedAt);
       if(active.current===controller)setFallback(snapshot);
       return;
     }
     if(!r.ok)throw Error("Model unavailable");
     const data=parseApprovedModelResponse(await r.json(),model,evidence.map(e=>e.id));
     if(active.current!==controller)return;
     // Independently apply the server's lexical guards before rendering or
     // handing generated text to chat history. Only the approved snapshot counts.
     const reason=!inspectFinancialNumberGrounding(data.summary,evidence).passed?"number-grounding":
       !inspectFinancialMetricGrounding(data.summary,evidence).passed?"metric-grounding":
       !inspectFinancialAvailabilityGrounding(data.summary,evidence).passed?"availability-grounding":null;
     if(reason){setFallback(buildEvidenceFallback(reason,evidence,JSON.parse(handoffText).receivedAt));return;}
     if(onResult)onResult(data);else setResult(data);
   }catch{if(active.current===controller)setError("Modelová analýza se nezdařila. Ověř lokální konfiguraci.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 return <div className="space-y-2 border-t border-[var(--border)] pt-3" data-approved-model-analysis>
   <p className="text-sm font-semibold">Experimentální analýza lokálním modelem: {model}</p>
   <p className="text-xs leading-5 text-[var(--muted)]">Předá přesně výše zobrazený podklad službě Ollama na 127.0.0.1:11434. Obsahuje osobní finanční informace. FinanceOS nemůže nezávisle ověřit, že lokální služba nepředává data dál. Použij pouze důvěryhodnou offline instalaci s vypnutým cloudem.</p>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/>Souhlasím s jednorázovým předáním zobrazeného podkladu tomuto modelu.</label>
   <button type="button" className="finance-action" disabled={!approved||busy} onClick={()=>void run()}>{busy?"Model analyzuje…":"Analyzovat schválený podklad"}</button>
   {busy?<button type="button" className="finance-action" onClick={cancel}>Zrušit čekání na model</button>:null}
   {error?<p role="alert" className="text-sm text-[var(--warning)]">{error}</p>:null}
   {fallback?<section data-ai-evidence-fallback aria-label="Náhradní odpověď z finančních podkladů" className="space-y-2 rounded-xl border border-[var(--border)] p-3" aria-live="polite">
     <h3 className="text-sm font-semibold">Náhradní odpověď z finančních podkladů</h3>
     <p className="text-xs text-[var(--warning)]">{fallback.error} Text modelu nebyl přijat.</p>
     <p className="text-xs">Níže jsou původní schválená zjištění aplikace, nikoli nová modelová interpretace nebo nové ocenění. Vlastní otázka může zůstat nezodpovězena.</p>
     <AiEvidencePanel evidence={fallback.evidence} stage="direct" receivedAt={fallback.receivedAt}/>
     <p className="text-xs text-[var(--muted)]">Tato náhradní odpověď se neukládá jako modelová odpověď do historie chatu.</p>
   </section>:null}
   {result?<div className="rounded-xl border border-[var(--border)] p-3" aria-live="polite"><p className="text-xs font-semibold">Neověřená interpretace modelu</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{result.summary}</p><AiEvidencePanel evidence={evidence} stage="direct"/></div>:null}
 </div>;
}
