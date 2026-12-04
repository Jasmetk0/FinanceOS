"use client";
import {useEffect,useRef,useState} from "react";
import {AiEvaluationStudio} from "./ai-evaluation-studio";
import {AiExperimentStudio} from "./ai-experiment-studio";
import type {InstalledModel} from "@/lib/shared/ai-model-inventory";
import type {PromptVariant} from "@/lib/server/ai-prompt-experiments";
import {parseRow,stats,variants,reportSource,type Manifest,type Run,type Case} from "@/lib/shared/ai-browser-experiment";
import {AiBrowserExperiment} from "./ai-browser-experiment";
export function AiBenchmarkCenter({models,manifest}:{models:InstalledModel[];manifest:Manifest}){
 const [name,setName]=useState(models[0]?.name??"");
 const [variant,setVariant]=useState<PromptVariant>("baseline"),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[current,setCurrent]=useState<Run|null>(null),[runs,setRuns]=useState<Run[]>([]),[message,setMessage]=useState("");
 const [batchBusy,setBatchBusy]=useState(false);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 const model=models.find(m=>m.name===name);
 async function start(){
   if(!model||!confirmed||active.current||batchBusy)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setConfirmed(false);setMessage("");
   const rows:Case[]=[];setCurrent({model,variant,rows:[],complete:false});
   try{
     for(let i=0;i<manifest.cases.length;i++){
       const response=await fetch("/api/analyst/benchmark",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},signal:controller.signal,body:JSON.stringify({model:model.name,digest:model.digest,variant,caseId:manifest.cases[i].id,confirmed:true})});
       if(active.current!==controller)return;
       if(!response.ok)throw Error("Benchmark request failed");
       const row=parseRow(await response.json(),manifest,i,model,variant);
       if(active.current!==controller)return;
       rows.push(row);setCurrent({model,variant,rows:[...rows],complete:false});
     }
     if(active.current!==controller)return;
     const complete={model,variant,rows:[...rows],complete:true};setCurrent(complete);setRuns(old=>[...old,complete].slice(-3));setMessage("Benchmark dokončen.");
   }catch{if(active.current===controller)setMessage("Benchmark přerušen. Zkontroluj model, digest nebo souběžný požadavek. Neúplný běh není v porovnání.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function stop(){
   active.current?.abort();active.current=null;setBusy(false);setConfirmed(false);setMessage("Čekání zastaveno; model může ještě dokončovat poslední požadavek.");
 }
 return <section data-ai-benchmark-center className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Syntetický benchmark">
   <h3 className="text-sm font-semibold">Benchmark Center</h3>
   <p className="text-xs text-[var(--muted)]">{manifest.cases.length} pevných fiktivních scénářů, bez přístupu k účtům, historii či profilu. Běh může trvat dlouho. Použij důvěryhodnou offline službu. Výsledky pouze v paměti stránky; obnovení seznamu je ztratí.</p>
   <div className="grid gap-2 sm:grid-cols-2">
     <label className="text-xs">Model pro benchmark<select aria-label="Model pro benchmark" className="finance-field mt-1 w-full" value={name} disabled={busy} onChange={e=>{setName(e.target.value);setConfirmed(false);}}>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>
     <label className="text-xs">Instrukce benchmarku<select aria-label="Instrukce benchmarku" className="finance-field mt-1 w-full" value={variant} disabled={busy} onChange={e=>{setVariant(e.target.value as PromptVariant);setConfirmed(false);}}>{variants.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   </div>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} disabled={busy||!model} onChange={e=>setConfirmed(e.target.checked)}/>Souhlasím se spuštěním všech fiktivních scénářů na vybraném modelu.</label>
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={!confirmed||busy||batchBusy||!model} onClick={()=>void start()}>Spustit benchmark</button>{busy?<button type="button" className="finance-action" onClick={stop}>Zastavit benchmark</button>:null}</div>
   {current?<div className="space-y-2"><p className="text-xs">{current.model.name} · {current.variant} · {current.rows.length}/{manifest.cases.length}</p><progress className="w-full" aria-label="Průběh benchmarku" max={manifest.cases.length} value={current.rows.length}/><p className="text-xs">Platné odpovědi: {stats(current).valid}. Přítomné číselné značky: {stats(current).present}/{stats(current).total}. Významová správnost dosud neověřena.</p>
     <details><summary className="cursor-pointer text-xs font-semibold">Jednotlivé odpovědi a kritéria</summary>{current.rows.map(c=><div key={c.id} className="mt-2 space-y-1 rounded border border-[var(--border)] p-2 text-xs"><strong>{c.id} · {c.latencyMs} ms</strong><p className="whitespace-pre-wrap break-words">{c.summary??"Neplatná odpověď"}</p>{c.rubric.map((x,i)=><p key={i}>{x}</p>)}{c.critical.map((x,i)=><p key={i}>Kritické kritérium: {x}</p>)}</div>)}</details></div>:null}
   {message?<p role="status" className="text-xs">{message}</p>:null}
   {runs.length?<div className="overflow-x-auto"><table className="w-full text-xs text-left"><caption className="text-left font-semibold">Porovnání dokončených běhů (poslední 3)</caption><thead><tr>{["Model / instrukce","Platné","Číselné značky","Medián platných (ms)"].map(x=><th key={x} className="p-2" scope="col">{x}</th>)}</tr></thead><tbody>{runs.map((r,i)=>{const s=stats(r);return <tr key={i} className="border-t border-[var(--border)]"><td className="p-2 break-all">{r.model.name} / {r.variant}<span className="block text-[var(--muted)]">{r.model.digest}</span></td><td className="p-2">{s.valid}/{r.rows.length}</td><td className="p-2">{s.present}/{s.total}</td><td className="p-2">{s.median??"—"}</td></tr>;})}</tbody></table><p className="text-xs text-[var(--muted)]">Technické porovnání, nikoli pořadí inteligence. Správnost významu vyžaduje ruční posouzení.</p></div>:null}
   <AiEvaluationStudio manifest={manifest} sources={runs.map(r=>reportSource(r,manifest))}/>
   {models.length>=2?<AiBrowserExperiment models={models} manifest={manifest} disabled={busy} onBusyChange={setBatchBusy}/>:null}
   <AiExperimentStudio/>
 </section>;
}
