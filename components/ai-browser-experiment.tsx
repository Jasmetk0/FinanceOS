"use client";
import {useEffect,useRef,useState} from "react";
import {browserExperimentPlan,runBrowserExperiment,variants,type Manifest} from "@/lib/shared/ai-browser-experiment";
import type {InstalledModel} from "@/lib/shared/ai-model-inventory";
import type {PromptVariant} from "@/lib/server/ai-prompt-experiments";
import type {StudioBundle} from "@/lib/server/ai-evaluation-studio";
export function AiBrowserExperiment({models,manifest,disabled,onBusyChange}:{models:InstalledModel[];manifest:Manifest;disabled:boolean;onBusyChange:(busy:boolean)=>void}){
 const [names,setNames]=useState<string[]>([]),[repeats,setRepeats]=useState(2),[variant,setVariant]=useState<PromptVariant>("baseline"),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[progress,setProgress]=useState<{completed:number;total:number;round:number;model:string}|null>(null),[bundles,setBundles]=useState<StudioBundle[]>([]);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;onBusyChange(false);},[onBusyChange]);
 const selected=models.filter(m=>names.includes(m.name));
 let valid=false;try{browserExperimentPlan(selected,repeats);valid=true;}catch{/* incomplete selection */}
 const total=selected.length*repeats*manifest.cases.length;
 function change(name:string,checked:boolean){setConfirmed(false);setNames(old=>checked?[...old,name]:old.filter(n=>n!==name));}
 async function start(){
   if(!valid||!confirmed||disabled||active.current)return;
   if(bundles.length&&!window.confirm("Nahradit předchozí výsledky v paměti? Nejprve je můžeš exportovat."))return;
   const controller=new AbortController();active.current=controller;setBusy(true);onBusyChange(true);setConfirmed(false);setBundles([]);setProgress(null);setMessage("");
   try{
     const completed=await runBrowserExperiment(selected,repeats,variant,manifest,controller.signal,p=>{if(active.current===controller)setProgress(p);});
     if(active.current===controller){setBundles(completed);setMessage("Experiment dokončen. Ruční hodnocení zbývá.");}
   }catch{if(active.current===controller)setMessage("Experiment přerušen. Zkontroluj modely, digesty nebo souběžnou inference. Neúplný experiment nelze exportovat.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);onBusyChange(false);}}
 }
 function stop(){active.current?.abort();active.current=null;setBusy(false);onBusyChange(false);setConfirmed(false);setMessage("Experiment zastaven; služba může ještě dokončovat poslední požadavek. Neúplný experiment nelze exportovat.");}
 function download(bundle:StudioBundle,i:number){
   const url=URL.createObjectURL(new Blob([JSON.stringify(bundle,null,2)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-experiment-run-"+String(i+1).padStart(3,"0")+".json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-browser-experiment aria-label="Spuštění modelového experimentu" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="text-sm font-semibold">Spuštění modelového experimentu</h3>
   <p className="text-xs text-[var(--muted)]">Pouze pevné fiktivní scénáře. Vyber 2–6 různých lokálních modelů a stejný počet opakování. Běhy se střídají sekvenčně. Stránku ponech otevřenou; obnovení seznamu nebo odchod experiment přeruší. Nepoužívej současně další inference. Výsledky nejsou uloženy na disk, dokud je neexportuješ.</p>
   <fieldset disabled={busy||disabled} className="space-y-2"><legend className="text-xs font-semibold">Kandidátní modely</legend>{models.map(m=><label key={m.name} className="flex items-start gap-2 text-xs break-all"><input type="checkbox" checked={names.includes(m.name)} disabled={!names.includes(m.name)&&names.length>=6} onChange={e=>change(m.name,e.target.checked)}/>{m.name}</label>)}
   <label className="block text-xs">Opakování experimentu<select aria-label="Opakování experimentu" className="finance-field mt-1 w-full" value={repeats} onChange={e=>{setRepeats(Number(e.target.value));setConfirmed(false);}}>{[2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label>
   <label className="block text-xs">Instrukce experimentu<select aria-label="Instrukce experimentu" className="finance-field mt-1 w-full" value={variant} onChange={e=>{setVariant(e.target.value as PromptVariant);setConfirmed(false);}}>{variants.map(v=><option key={v}>{v}</option>)}</select></label>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} disabled={!valid} onChange={e=>setConfirmed(e.target.checked)}/>Potvrzuji spuštění pouze fiktivních scénářů na vybraných důvěryhodných offline modelech.</label></fieldset>
   <p className="text-xs">Plán: {selected.length} modelů × {repeats} opakování × {manifest.cases.length} scénářů = {total} odpovědí.</p>
   {!valid&&selected.length>=2?<p className="text-xs">Vyber rozdílné digesty modelů.</p>:null}
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={!valid||!confirmed||busy||disabled} onClick={()=>void start()}>Spustit experiment</button>{busy?<button type="button" className="finance-action" onClick={stop}>Zastavit experiment</button>:null}</div>
   {progress?<div className="text-xs"><p>{progress.completed}/{progress.total} · opakování {progress.round} · {progress.model}</p><progress aria-label="Průběh experimentu" className="w-full" max={progress.total} value={progress.completed}/></div>:null}
   {message?<p role="status" className="text-xs">{message}</p>:null}
   {bundles.length?<div data-ai-browser-experiment-results className="space-y-2"><p className="text-xs">Dokončeno {bundles.length} běhů. Exportuj každý balíček pro ruční hodnocení a následné porovnání v Model Experiment Studiu. Technická selhání zůstávají selháním.</p>{bundles.map((b,i)=><div key={i} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>{i+1}. {b.report.model} · {b.report.validResponses}/{b.report.caseCount}</span><button type="button" className="finance-action" onClick={()=>download(b,i)}>Exportovat běh {i+1}</button></div>)}</div>:null}
 </section>;
}
