"use client";
import {useRef,useState} from "react";
import {loadClassicalEngine} from "@/lib/shared/ai-classical-engine";
import {CHAT_ANALYSIS_QUESTIONS,validLocalQuestion,type LocalAnalysisQuestion} from "@/lib/shared/local-analysis";

type Engine=ReturnType<typeof loadClassicalEngine>;
type Method="naive-bayes"|"centroid";
type Loaded={engine:Engine;name:string;bytes:number;digest:string|null};
type Suggestion={question:string;method:Method;result:ReturnType<Engine["predict"]>};
const MAX_FILE_BYTES=2*1024*1024;

export function AiClassicalRouter({question,disabled,onApply}:{question:string;disabled:boolean;onApply:(topic:LocalAnalysisQuestion)=>void}){
 const [loaded,setLoaded]=useState<Loaded|null>(null);
 const [method,setMethod]=useState<Method>("naive-bayes");
 const [suggestion,setSuggestion]=useState<Suggestion|null>(null);
 const [loading,setLoading]=useState(false);
 const [message,setMessage]=useState("");
 const generation=useRef(0);
 const fileInput=useRef<HTMLInputElement|null>(null);
 const text=question.trim();
 const active=suggestion?.question===text&&suggestion.method===method?suggestion.result:null;
 const label=active?.plan.topic?CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===active.plan.topic)?.label:null;
 function clear(){
   generation.current++;
   setLoaded(null);setSuggestion(null);setLoading(false);setMessage("");
   if(fileInput.current)fileInput.current.value="";
 }
 async function load(file:File|null){
   const ticket=++generation.current;
   setLoaded(null);setSuggestion(null);setMessage("");setLoading(false);
   if(!file)return;
   if(file.size<1||file.size>MAX_FILE_BYTES){setMessage("Soubor musí mít velikost nejvýše 2 MiB.");return;}
   setLoading(true);
   try{
     const bytes=await file.arrayBuffer();
     if(bytes.byteLength!==file.size||bytes.byteLength>MAX_FILE_BYTES)throw Error("Invalid file length");
     const engine=loadClassicalEngine(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
     const digest=globalThis.crypto?.subtle?Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join(""):null;
     if(generation.current===ticket)setLoaded({engine,name:file.name,bytes:file.size,digest});
   }catch{if(generation.current===ticket)setMessage("Model nelze načíst: neplatný formát nebo váhy.");}
   finally{if(generation.current===ticket)setLoading(false);}
 }
 function suggest(){
   if(disabled||loading||!loaded||!validLocalQuestion(text))return;
   setMessage("");setSuggestion(null);
   try{setSuggestion({question:text,method,result:loaded.engine.predict(text,method)});}
   catch{setMessage("Návrh se nepodařilo sestavit.");}
 }
 return <details data-ai-classical-router className="space-y-2 rounded-xl border border-[var(--border)] p-3">
   <summary className="cursor-pointer text-sm font-semibold">Experimentální místní výběr tématu</summary>
   <p className="text-xs text-[var(--muted)]">Načti vlastní datový export engine.json (syntetický trénink). Soubor i otázka zůstávají v paměti tohoto chatu; žádné odesílání ani automatické načítání finančních podkladů. Kontrola formátu nepotvrzuje původ nebo přesnost modelu. Návrh vždy zkontroluj.</p>
   <div className="flex flex-wrap gap-2">
     <label className="block min-w-0 flex-1 text-xs">Soubor místního klasifikátoru<input ref={fileInput} aria-label="Soubor místního klasifikátoru" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={disabled||loading} onChange={e=>void load(e.target.files?.[0]??null)}/></label>
     <button type="button" className="finance-action self-end" disabled={disabled||(!loaded&&!loading&&!message)} onClick={clear}>Odebrat klasifikátor</button>
   </div>
   {loading?<p role="status" className="text-xs">Načítám místní model…</p>:null}
   {message?<p role="alert" className="text-xs text-[var(--warning)]">{message}</p>:null}
   {loaded?<div data-ai-classical-loaded className="space-y-2">
     <p className="break-all text-xs">Načteno: {loaded.name} ({loaded.bytes} B). Původ neověřen.</p>
     {loaded.digest?<p className="break-all text-xs text-[var(--muted)]">SHA-256: {loaded.digest}</p>:null}
     <label className="block text-xs">Metoda<select aria-label="Metoda místního klasifikátoru" className="finance-field mt-1 w-full" value={method} disabled={disabled} onChange={e=>{setMethod(e.target.value==="centroid"?"centroid":"naive-bayes");setSuggestion(null);}}><option value="naive-bayes">Naivní Bayes</option><option value="centroid">TF-IDF centroid</option></select></label>
     <button type="button" className="finance-action" disabled={disabled||!validLocalQuestion(text)} onClick={suggest}>Navrhnout téma místně</button>
     {active?<div data-ai-classical-suggestion className="space-y-2 rounded-lg border border-[var(--border)] p-2 text-xs">
       <p className="font-semibold">{label?"Návrh: "+label:active.decision==="unsupported"?"Požadavek mimo podporované analýzy":"Upřesni otázku"}</p>
       <p className="text-[var(--muted)]">Router: {active.router.decision} · Ochrana: {active.gate.decision}. Nejde o ověřenou odpověď ani oprávnění k analýze.</p>
       {active.plan.topic?<button type="button" className="finance-action" disabled={disabled} onClick={()=>{if(!disabled&&active.plan.topic){onApply(active.plan.topic);setSuggestion(null);}}}>Použít navržené téma</button>:null}
     </div>:null}
   </div>:null}
 </details>;
}
