"use client";
import {useEffect,useRef,useState} from "react";
import type {ModelGeneration} from "@/lib/server/ai-model-registry";
import {AiModelFileCheck} from "./ai-model-file-check";
import {AiImprovementAnalytics} from "./ai-improvement-analytics";
import {AiHoldoutStudio} from "./ai-holdout-studio";
const MAX_FILE=512*1024,MAX_GENERATION=3*1024*1024;
const pct=(v:number|null)=>v===null?"Nedokončeno":v.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function AiModelRegistry({datasetHash}:{datasetHash:string}){
 const [entries,setEntries]=useState<ModelGeneration[]>([]),[name,setName]=useState(""),[report,setReport]=useState<File|null>(null),[bundles,setBundles]=useState<File[]>([]),[linked,setLinked]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const active=useRef<AbortController|null>(null),reportInput=useRef<HTMLInputElement|null>(null),bundleInput=useRef<HTMLInputElement|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 async function read(file:File,max:number){
   if(!file.size||file.size>max)throw Error("Invalid file");
   return JSON.parse(await file.text()) as unknown;
 }
 async function register(produce:()=>Promise<unknown>){
   if(active.current||entries.length>=6)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setMessage("");
   try{
     const raw=await produce(),body=JSON.stringify(raw);
     if(controller.signal.aborted)return;
     if(new TextEncoder().encode(body).length>MAX_GENERATION)throw Error("Too large");
     const response=await fetch("/api/analyst/model-registry",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid generation");
     const data=await response.json() as ModelGeneration;
     if(data.source?.schema!=="financeos-model-generation-v1"||data.summary?.deployable!==false||data.summary.weightsVerified!==false||!/^[a-f0-9]{64}$/.test(data.summary.adapterSha256))throw Error("Invalid response");
     if(active.current!==controller)return;
     if(entries.some(e=>e.summary.adapterSha256===data.summary.adapterSha256||e.summary.name===data.summary.name))throw Error("Duplicate generation");
     setEntries(old=>[...old,data]);setMessage("Generace přidána do registru. Není aktivována.");
     setName("");setReport(null);setBundles([]);setLinked(false);
     if(reportInput.current)reportInput.current.value="";
     if(bundleInput.current)bundleInput.current.value="";
   }catch{if(active.current===controller)setMessage("Generaci nelze přidat. Zkontroluj report trénování, jedinečný název a adaptér, počet běhů, jejich digest a instrukce.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function add(){
   if(!report||!name.trim()||(bundles.length>0&&(!linked||bundles.length<2||bundles.length>5)))return;
   void register(async()=>({schema:"financeos-model-generation-v1",name:name.trim(),trainingReport:await read(report,MAX_FILE),benchmarkBundles:await Promise.all(bundles.map(b=>read(b,MAX_FILE))),declaredRuntimeLink:bundles.length>0&&linked}));
 }
 function save(entry:ModelGeneration){
   const url=URL.createObjectURL(new Blob([JSON.stringify(entry.source)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-generation-"+entry.summary.generationId.slice(0,12)+".json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-model-registry aria-label="AI Model Registry" className="space-y-3 rounded-xl border border-[var(--border)] p-3 text-xs">
   <h4 className="text-sm font-semibold">AI Model Registry</h4>
   <p className="text-[var(--muted)]">Až šest různých deklarovaných adaptérů v paměti. Záznam obsahuje report trénování a volitelně 2–5 aktuálních benchmarkových balíčků jednoho modelu a instrukcí. Smoke testy nejsou generace. Názvy bez osobních údajů; importované reporty posíláme pouze lokálnímu API. Exportuj každý záznam před odchodem ze stránky.</p>
   <fieldset disabled={busy||entries.length>=6} className="space-y-2">
     <legend className="font-semibold">Nová generace</legend>
     <label className="block">Název generace<input aria-label="Název generace" className="finance-field mt-1 w-full" maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
     <label className="block">Trénovací report<input ref={reportInput} aria-label="Report generace" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" onChange={e=>{setReport(e.target.files?.[0]??null);setLinked(false);}}/></label>
     <label className="block">Volitelné benchmarkové balíčky<input ref={bundleInput} aria-label="Benchmarky generace" type="file" multiple accept=".json,application/json" className="finance-field mt-1 w-full" onChange={e=>{setBundles(Array.from(e.target.files??[]));setLinked(false);}}/></label>
     {bundles.length?<label className="flex items-start gap-2"><input type="checkbox" checked={linked} onChange={e=>setLinked(e.target.checked)}/>Prohlašuji, že tento runtime odpovídá uvedenému adaptéru. Toto propojení není ověřeno.</label>:null}
     <button type="button" className="finance-action" disabled={!report||!name.trim()||(bundles.length>0&&(!linked||bundles.length<2||bundles.length>5))} onClick={add}>Přidat generaci</button>
     <label className="block">Import uložené generace<input aria-label="Import generace" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void register(()=>read(file,MAX_GENERATION));}}/></label>
   </fieldset>
   <p>Generace: {entries.length}/6</p>
   {entries.map(e=>{const s=e.summary,b=s.benchmark;return <div data-ai-generation key={s.generationId} className="space-y-2 rounded-lg border border-[var(--border)] p-2">
     <p className="font-semibold break-words">{s.name} · {s.baseModelType} · {s.options.method}</p>
     <p>{s.datasetSchema} · {s.datasetHash===datasetHash?"Aktuální dataset":"Jiný dataset"} · rank {s.options.rank} · {s.options.epochs} epoch</p>
     <p className="break-all">Adaptér SHA-256: {s.adapterSha256}</p><p className="break-all">Identita deklarovaných základních souborů: {s.baseIdentity}</p>
     <p>Finální validační loss: {s.loss.final.toLocaleString("cs-CZ",{maximumFractionDigits:6})}</p>
     {b?<div className="space-y-1"><p className="font-semibold">Deklarované propojení s runtime – neověřeno</p><p className="break-all">{b.model} · digest {b.declaredDigest}</p><p>{b.repetitions} běhů · {b.totalCases} případů · úspěšnost {pct(b.passRatePct)} · nejslabší běh {pct(b.worstPassRatePct)}</p><p>Kritické {b.critical} · technické {b.technical} · nehodnoceno {b.pending}</p></div>:<p>Bez benchmarkového propojení.</p>}
     <p>Registr sám váhy neověřuje · registrace není nasazení.</p>
     <AiModelFileCheck trainingReport={e.source.trainingReport}/>
     <AiImprovementAnalytics trainingReport={e.source.trainingReport}/>
     <AiHoldoutStudio trainingReport={e.source.trainingReport}/>
     <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy} onClick={()=>save(e)}>Exportovat generaci</button><button type="button" className="finance-action" disabled={busy} onClick={()=>{if(window.confirm("Odebrat generaci z paměti?"))setEntries(old=>old.filter(x=>x.summary.generationId!==s.generationId));}}>Odebrat generaci</button></div>
   </div>;})}
   {message?<p role="status">{message}</p>:null}
 </section>;
}
