"use client";
import {useEffect,useRef,useState} from "react";
import type {StudioBundle} from "@/lib/server/ai-evaluation-studio";
import {ERROR_CATEGORIES,ERROR_CATALOG_SCHEMA,MAX_ERROR_CATALOG_BYTES,isFailedVerdict,type ErrorNote,type ErrorCategory} from "@/lib/shared/ai-error-catalog";
const labels:Record<ErrorCategory,string>={"incorrect-number":"Chybné číslo","unsupported-claim":"Nedoložené tvrzení","missing-uncertainty":"Chybějící nejistota","scope-confusion":"Záměna rozsahu","incorrect-interpretation":"Chybná interpretace","incomplete-answer":"Neúplná odpověď","other-semantic":"Jiná významová chyba",transport:"Technické selhání"};
export function AiErrorCatalog({bundle,disabled}:{bundle:StudioBundle;disabled:boolean}){
 const [notes,setNotes]=useState<ErrorNote[]>([]),[caseId,setCaseId]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 const failures=bundle.report.results.filter((_,i)=>isFailedVerdict(bundle.review.cases[i].verdict));
 const selected=failures.find(c=>c.id===caseId);
 const technical=selected?.transport==="invalid";
 const note=selected?notes.find(n=>n.caseId===selected.id):undefined;
 const stale=notes.filter(n=>!failures.some(c=>c.id===n.caseId));
 function add(){
   if(!selected||note||disabled||busy)return;
   setNotes(old=>[...old,{caseId:selected.id,category:technical?"transport":"other-semantic",explanation:"",correctedSummary:null,confirmed:false}]);setMessage("");
 }
 function update(patch:Partial<Omit<ErrorNote,"caseId">>){
   if(!note||busy||disabled)return;
   setNotes(old=>old.map(n=>n.caseId===caseId?{...n,...patch}:n));setMessage("");
 }
 async function exportCatalog(){
   if(!notes.length||stale.length||active.current||disabled)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setMessage("");
   try{
     const body=JSON.stringify({bundle,notes:notes.map(n=>({...n,explanation:n.explanation.trim(),correctedSummary:n.correctedSummary?.trim()||null}))});
     if(new TextEncoder().encode(body).length>MAX_ERROR_CATALOG_BYTES)throw Error("Too large");
     const response=await fetch("/api/analyst/error-catalog",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid notes");
     const catalog=await response.json();
     if(catalog.schema!==ERROR_CATALOG_SCHEMA||catalog.trainingEligible!==false||catalog.source?.reportHash!==bundle.review.reportHash)throw Error("Invalid response");
     if(active.current!==controller)return;
     const url=URL.createObjectURL(new Blob([JSON.stringify(catalog,null,2)+"\n"],{type:"application/json"}));
     try{const a=document.createElement("a");a.href=url;a.download="financeos-benchmark-diagnostics-"+bundle.review.reportHash.slice(0,12)+".json";a.click();}
     finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
     setMessage("Diagnostický katalog exportován.");
   }catch{if(active.current===controller)setMessage("Katalog nelze ověřit. Doplň vysvětlení, u potvrzené opravy všechny očekávané značky a zkontroluj aktuální verdikty.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 return <section data-ai-error-catalog aria-label="Katalog chyb benchmarku" className="space-y-2 rounded-lg border border-[var(--border)] p-3 text-xs">
   <h4 className="text-sm font-semibold">Katalog chyb benchmarku</h4>
   <p className="text-[var(--muted)]">Pouze diagnostika fiktivních scénářů. Ručně popiš chybu a případně navrhni opravu. Potvrzení není automatická kontrola správnosti. Tyto otázky ani opravy nesmí být trénovacími daty; pro trénink vytvoříme nové nezávislé scénáře. Nevkládej osobní údaje. Poznámky se při změně nebo zavření běhu neukládají, exportuj je předem.</p>
   <label className="block">Chybný případ<select aria-label="Chybný případ" className="finance-field mt-1 w-full" value={selected?caseId:""} disabled={disabled||busy} onChange={e=>{setCaseId(e.target.value);setMessage("");}}><option value="">Vyber případ ({failures.length})</option>{failures.map(c=><option key={c.id} value={c.id}>{c.id}</option>)}</select></label>
   {selected?<div className="space-y-2">
     <p className="whitespace-pre-wrap break-words">{selected.summary??"Technické selhání bez odpovědi"}</p>
     {!note?<button type="button" className="finance-action" disabled={disabled||busy} onClick={add}>Přidat diagnostický záznam</button>:<>
       <label className="block">Typ chyby<select aria-label="Typ chyby" className="finance-field mt-1 w-full" value={note.category} disabled={disabled||busy||technical} onChange={e=>update({category:e.target.value as ErrorCategory,confirmed:false})}>{ERROR_CATEGORIES.filter(c=>technical?c==="transport":c!=="transport").map(c=><option key={c} value={c}>{labels[c]}</option>)}</select></label>
       <label className="block">Vysvětlení chyby<textarea aria-label="Vysvětlení chyby" className="finance-field mt-1 w-full" maxLength={500} value={note.explanation} disabled={disabled||busy} onChange={e=>update({explanation:e.target.value,confirmed:false})}/></label>
       {!technical?<><label className="block">Navržená opravená odpověď<textarea aria-label="Navržená opravená odpověď" className="finance-field mt-1 w-full" maxLength={1200} value={note.correctedSummary??""} disabled={disabled||busy} onChange={e=>update({correctedSummary:e.target.value||null,confirmed:false})}/></label>
       <label className="flex items-start gap-2"><input type="checkbox" checked={note.confirmed} disabled={disabled||busy||!note.explanation.trim()||!note.correctedSummary?.trim()} onChange={e=>update({confirmed:e.target.checked})}/>Ručně potvrzuji opravu podle všech podkladů a kritérií.</label></>:null}
     </>}
   </div>:null}
   <p>Záznamy: {notes.length} · potvrzené opravy: {notes.filter(n=>n.confirmed).length}</p>
   {stale.length?<p>Verdikt některého případu se změnil. Před exportem odeber neplatné záznamy.</p>:null}
   {notes.map(n=><div key={n.caseId} className="flex flex-wrap items-center justify-between gap-2"><span>{n.caseId} · {labels[n.category]}{n.confirmed?" · potvrzeno":""}</span><button type="button" className="finance-action" disabled={disabled||busy} onClick={()=>{setNotes(old=>old.filter(x=>x.caseId!==n.caseId));setMessage("");}}>Odebrat záznam {n.caseId}</button></div>)}
   <button type="button" className="finance-action" disabled={disabled||busy||!notes.length||!!stale.length||notes.some(n=>!n.explanation.trim())} onClick={()=>void exportCatalog()}>Exportovat diagnostický katalog</button>
   {message?<p role="status">{message}</p>:null}
 </section>;
}
