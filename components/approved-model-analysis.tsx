"use client";
import {useEffect,useRef,useState} from "react";
import {parseApprovedModelResponse,type LocalFinding} from "@/lib/shared/local-analysis";
import {screenApprovedModelNumericContext} from "@/lib/shared/local-model-numeric-screen";
export function ApprovedModelAnalysis({model,handoffText,evidence}:{model:string;handoffText:string;evidence:readonly LocalFinding[]}){
 const [approved,setApproved]=useState(false);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<{summary:string;evidenceIds:string[]}|null>(null);
 const [error,setError]=useState("");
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
   setApproved(false);setBusy(true);setResult(null);setError("");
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
     if(r.status===422){setError("Model použil nedoložené číslo nebo změnil jeho větný kontext. Interpretace byla skryta; použij původní zjištění FinanceOS.");return;}
     if(!r.ok)throw Error("Model unavailable");
     const raw=await r.json();
     if(active.current!==controller)return;
     const data=parseApprovedModelResponse(raw,model,evidence.map(e=>e.id));
     if(!screenApprovedModelNumericContext(data.summary,evidence)){setError("Číselné věty modelu neodpovídají schváleným podkladům. Použij původní zjištění FinanceOS.");return;}
     if(active.current===controller)setResult(data);
   }catch{if(active.current===controller)setError("Modelová analýza se nezdařila. Ověř lokální konfiguraci.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 return <div className="space-y-2 border-t border-[var(--border)] pt-3" data-approved-model-analysis>
   <p className="text-sm font-semibold">Experimentální analýza lokálním modelem: {model}</p>
   <p className="text-xs leading-5 text-[var(--muted)]">Předá přesně výše zobrazený podklad službě Ollama na 127.0.0.1:11434. Obsahuje osobní finanční informace. FinanceOS nemůže nezávisle ověřit, že lokální služba nepředává data dál. Použij pouze důvěryhodnou offline instalaci s vypnutým cloudem.</p>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/>Souhlasím s jednorázovým předáním zobrazeného podkladu tomuto modelu.</label>
   <button type="button" className="finance-action" disabled={!approved||busy} onClick={()=>void run()}>{busy?"Model analyzuje…":"Analyzovat schválený podklad"}</button>
   {busy?<button type="button" className="finance-action" onClick={cancel}>Zrušit čekání na model</button>:null}
   {error?<div className="space-y-2" aria-live="polite">
     <p role="alert" className="text-sm text-[var(--warning)]">{error}</p>
     <section aria-label="Původní zjištění FinanceOS" className="rounded-xl border border-[var(--border)] p-3 space-y-2">
       <p className="text-sm font-semibold">Původní zjištění FinanceOS</p>
       <p className="text-xs leading-5 text-[var(--muted)]">Poslední zobrazený podklad, nikoliv nová analýza. Údaje mohou být zastaralé; před dalším použitím obnov report. Modelová odpověď není dostupná.</p>
       {evidence.map(f=><div key={f.id} data-model-fallback-evidence={f.id} className="rounded-lg border border-[var(--border)] p-2">
         <p className="text-xs font-semibold">{f.title} · {f.status==="attention"?"Ke kontrole":f.status==="unavailable"?"Nedoloženo":"Zjištěno"}</p>
         <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--muted)]">{f.detail}</p>
       </div>)}
       <p className="text-xs text-[var(--muted)]">Bez dalšího požadavku na model nebo nového přenosu dat. Opakování vyžaduje nový souhlas.</p>
     </section>
   </div>:null}
   {result?<div className="rounded-xl border border-[var(--border)] p-3" aria-live="polite"><p className="text-xs font-semibold">Neověřená interpretace modelu</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{result.summary}</p><p className="mt-3 text-xs font-semibold">Schválené podklady odpovědi</p>{result.evidenceIds.map(id=>{const finding=evidence.find(e=>e.id===id);return finding?<div key={id} data-model-evidence={id} className="mt-2 rounded-lg border border-[var(--border)] p-2"><p className="text-xs font-semibold">{finding.title}</p><p className="mt-1 text-xs text-[var(--muted)]">{finding.detail}</p></div>:null;})}<p className="mt-2 text-xs text-[var(--muted)]">Ověřeny identifikátory a doslovná shoda číselných vět s podklady. Ostatní text, vztahy mezi větami a slovně zapsané hodnoty nejsou ověřeny.</p></div>:null}
 </div>;
}
