"use client";
import {useEffect,useRef,useState} from "react";
import {AiEvaluationStudio} from "./ai-evaluation-studio";
import {AiExperimentStudio} from "./ai-experiment-studio";
import type {InstalledModel} from "@/lib/shared/ai-model-inventory";
import type {benchmarkManifest,runBenchmarkCase} from "@/lib/server/ai-benchmark-case";
import type {PromptVariant} from "@/lib/server/ai-prompt-experiments";
type Manifest=ReturnType<typeof benchmarkManifest>;
type Response=Awaited<ReturnType<typeof runBenchmarkCase>>;
type Case=Response["result"];
type Run={model:InstalledModel;variant:PromptVariant;rows:Case[];complete:boolean};
const variants:PromptVariant[]=["baseline","evidence-first","verification-first"];
function parseRow(raw:unknown,manifest:Manifest,index:number,model:InstalledModel,variant:PromptVariant):Case{
 const expected=manifest.cases[index];
 if(!raw||typeof raw!=="object")throw Error("Invalid response");
 const r=raw as Response;
 if(r.suite!==manifest.suite||r.fingerprint!==manifest.fingerprint||r.model!==model.name||r.digest!==model.digest||r.prompt?.id!==variant||JSON.stringify(r.prompt)!==JSON.stringify(manifest.prompts.find(p=>p.id===variant)))throw Error("Invalid identity");
 const c=r.result;
 if(!c||c.id!==expected.id||c.topic!==expected.topic||!Number.isSafeInteger(c.latencyMs)||c.latencyMs<0||c.semanticReview!=="pending"||
 !(c.transport==="valid"&&typeof c.summary==="string"&&c.summary.trim()&&c.summary.length<=1200||c.transport==="invalid"&&c.summary===null)||
 JSON.stringify(c.rubric)!==JSON.stringify(expected.rubric)||JSON.stringify(c.critical)!==JSON.stringify(expected.critical)||!Array.isArray(c.markers)||c.markers.length!==expected.markers.length||
 !c.markers.every((m,i)=>m.label===expected.markers[i].label&&m.value===expected.markers[i].value&&m.unit===expected.markers[i].unit&&typeof m.present==="boolean"&&(c.transport==="valid"||!m.present)))throw Error("Invalid result");
 return c;
}
function stats(run:Run){
 const valid=run.rows.filter(c=>c.transport==="valid");
 const markers=run.rows.flatMap(c=>c.markers);
 const times=valid.map(c=>c.latencyMs).sort((a,b)=>a-b),mid=Math.floor(times.length/2);
 return {valid:valid.length,present:markers.filter(m=>m.present).length,total:markers.length,median:times.length?(times.length%2?times[mid]:(times[mid-1]+times[mid])/2):null};
}
export function AiBenchmarkCenter({models,manifest}:{models:InstalledModel[];manifest:Manifest}){
 const [name,setName]=useState(models[0]?.name??"");
 const [variant,setVariant]=useState<PromptVariant>("baseline"),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[current,setCurrent]=useState<Run|null>(null),[runs,setRuns]=useState<Run[]>([]),[message,setMessage]=useState("");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 const model=models.find(m=>m.name===name);
 async function start(){
   if(!model||!confirmed||active.current)return;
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
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={!confirmed||busy||!model} onClick={()=>void start()}>Spustit benchmark</button>{busy?<button type="button" className="finance-action" onClick={stop}>Zastavit benchmark</button>:null}</div>
   {current?<div className="space-y-2"><p className="text-xs">{current.model.name} · {current.variant} · {current.rows.length}/{manifest.cases.length}</p><progress className="w-full" aria-label="Průběh benchmarku" max={manifest.cases.length} value={current.rows.length}/><p className="text-xs">Platné odpovědi: {stats(current).valid}. Přítomné číselné značky: {stats(current).present}/{stats(current).total}. Významová správnost dosud neověřena.</p>
     <details><summary className="cursor-pointer text-xs font-semibold">Jednotlivé odpovědi a kritéria</summary>{current.rows.map(c=><div key={c.id} className="mt-2 space-y-1 rounded border border-[var(--border)] p-2 text-xs"><strong>{c.id} · {c.latencyMs} ms</strong><p className="whitespace-pre-wrap break-words">{c.summary??"Neplatná odpověď"}</p>{c.rubric.map((x,i)=><p key={i}>{x}</p>)}{c.critical.map((x,i)=><p key={i}>Kritické kritérium: {x}</p>)}</div>)}</details></div>:null}
   {message?<p role="status" className="text-xs">{message}</p>:null}
   {runs.length?<div className="overflow-x-auto"><table className="w-full text-xs text-left"><caption className="text-left font-semibold">Porovnání dokončených běhů (poslední 3)</caption><thead><tr>{["Model / instrukce","Platné","Číselné značky","Medián platných (ms)"].map(x=><th key={x} className="p-2" scope="col">{x}</th>)}</tr></thead><tbody>{runs.map((r,i)=>{const s=stats(r);return <tr key={i} className="border-t border-[var(--border)]"><td className="p-2 break-all">{r.model.name} / {r.variant}<span className="block text-[var(--muted)]">{r.model.digest}</span></td><td className="p-2">{s.valid}/{r.rows.length}</td><td className="p-2">{s.present}/{s.total}</td><td className="p-2">{s.median??"—"}</td></tr>;})}</tbody></table><p className="text-xs text-[var(--muted)]">Technické porovnání, nikoli pořadí inteligence. Správnost významu vyžaduje ruční posouzení.</p></div>:null}
   <AiEvaluationStudio sources={runs.map(r=>{const s=stats(r);return {modelDigest:r.model.digest,report:{suite:manifest.suite,fingerprint:manifest.fingerprint,prompt:manifest.prompts.find(p=>p.id===r.variant)!,model:r.model.name,syntheticOnly:true,caseCount:r.rows.length,validResponses:s.valid,numericMarkers:{present:s.present,total:s.total},semanticReview:"required",results:r.rows}};})}/>
   <AiExperimentStudio/>
 </section>;
}
