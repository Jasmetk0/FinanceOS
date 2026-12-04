"use client";
import {useEffect,useRef,useState} from "react";
import {AiCombinedReadiness} from "./ai-combined-readiness";
import type {assessDevelopmentCandidate} from "@/lib/server/ai-release-gate";
type Assessment=ReturnType<typeof assessDevelopmentCandidate>;
const labels:Record<string,string>={"current-corpus":"Aktuální dataset a oba hashe sad","training-review":"Všechny příklady schválené","training-review-binding":"Shoda přesného hodnocení s trénovacím reportem","file-identities":"Shoda deklarovaných souborů a konfigurace","paired-review":"Kompletní párové hodnocení","pass-rate":"Nejméně 90 % správných odpovědí adaptéru","critical":"Žádná kritická chyba adaptéru","technical":"Žádné technické selhání adaptéru","regressions":"Žádná regrese dříve správné odpovědi","improvements":"Nejméně jedno zlepšení"};
export function AiReleaseGate({comparison}:{comparison:unknown}){
 const [review,setReview]=useState<File|null>(null),[check,setCheck]=useState<File|null>(null),[result,setResult]=useState<Assessment|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [source,setSource]=useState<unknown>(null);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 async function assess(){
   if(!review||!check||active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setResult(null);setSource(null);setMessage("");
   try{
     if(!review.size||review.size>256*1024||!check.size||check.size>1024*1024)throw Error("Invalid size");
     const body=JSON.stringify({comparison,trainingReview:JSON.parse(await review.text()),fileCheck:JSON.parse(await check.text())});
     if(controller.signal.aborted)return;
     if(new TextEncoder().encode(body).length>4*1024*1024)throw Error("Too large");
     const response=await fetch("/api/analyst/release-gate",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid evidence");
     const data=await response.json() as Assessment;
     if(data.schema!=="financeos-development-release-assessment-v1"||data.deployable!==false||!Array.isArray(data.checks))throw Error("Invalid response");
     if(active.current===controller){setResult(data);setSource(JSON.parse(body) as unknown);setMessage("Kontrola kandidáta dokončena.");}
   }catch{if(active.current===controller)setMessage("Podklady nelze ověřit. Použij aktuální hodnocení datasetu, odpovídající kontrolu souborů a původní párový experiment.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function save(){
   if(!result)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-development-assessment.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-release-gate aria-label="Kontrola kandidáta modelu" className="space-y-2 border-t border-[var(--border)] pt-2">
   <h5 className="font-semibold">Model Release Gate – vývojová kontrola</h5>
   <p>Nejde o povolení k nasazení. Přidej původní hodnocení aktuální trénovací sady a report lokální kontroly souborů. Server znovu vypočítá všechny výsledky z podkladů; nepřebírá exportované souhrny.</p>
   <label className="block">Hodnocení datasetu pro kontrolu kandidáta<input aria-label="Hodnocení datasetu pro kontrolu kandidáta" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{setReview(e.target.files?.[0]??null);setResult(null);setSource(null);setMessage("");}}/></label>
   <label className="block">Kontrola souborů kandidáta<input aria-label="Kontrola souborů kandidáta" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{setCheck(e.target.files?.[0]??null);setResult(null);setSource(null);setMessage("");}}/></label>
   <button type="button" className="finance-action" disabled={busy||!review||!check} onClick={()=>void assess()}>Prověřit kandidáta</button>
   {result?<div data-ai-release-assessment className="space-y-2">
     <p className="font-semibold">{result.developmentEligible?"Vývojová kritéria splněna – pouze pro další nezávislé ověření":"Vývojová kritéria nesplněna"}</p>
     <ul className="space-y-1">{result.checks.map(c=><li key={c.id}>{c.passed?"Splněno":"Nesplněno"} · {labels[c.id]??c.id}</li>)}</ul>
     <p className="font-semibold">Produkční nasazení zůstává blokováno.</p>
     <p>Chybí nezávislý holdout, ověření skutečného runtime a explicitní produkční schválení. Importované podklady nejsou autentizované.</p>
     <button type="button" className="finance-action" onClick={save}>Exportovat kontrolu kandidáta</button>
     {source!==null?<AiCombinedReadiness key={result.assessmentHash} development={source} trainingReport={(comparison as {trainingReport:unknown}).trainingReport}/>:null}
   </div>:null}
   {message?<p role="status">{message}</p>:null}
 </section>;
}
