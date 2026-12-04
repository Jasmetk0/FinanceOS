"use client";
import {useEffect,useRef,useState} from "react";
import {createExperimentLibraryEntry,readExperimentLibrary,writeExperimentLibrary,MAX_LIBRARY_ENTRIES,type ExperimentLibrary,type LibraryMutation} from "@/lib/shared/ai-experiment-library";
import type {ExperimentCheckpoint,Manifest} from "@/lib/shared/ai-browser-experiment";
export function AiExperimentLibrary({checkpoint,manifest,disabled,onOpen}:{checkpoint:ExperimentCheckpoint|null;manifest:Manifest;disabled:boolean;onOpen:(file:File)=>void}){
 const [library,setLibrary]=useState<ExperimentLibrary|null>(null),[name,setName]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const mounted=useRef(false),active=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 async function perform(task:()=>Promise<ExperimentLibrary>,success:string){
   if(active.current||disabled)return;
   active.current=true;setBusy(true);setMessage("");
   try{const next=await task();if(mounted.current){setLibrary(next);setMessage(success);}}
   catch{if(mounted.current)setMessage("Knihovnu nelze načíst nebo změnit. Může být plná, nedostupná, poškozená či změněná v jiné kartě. Obnov seznam; původní záznamy se automaticky nemažou.");}
   finally{active.current=false;if(mounted.current)setBusy(false);}
 }
 function change(mutation:LibraryMutation,success:string){
   if(!library)return;
   void perform(()=>writeExperimentLibrary(library.revision,mutation),success);
 }
 function save(id?:string){
   if(!checkpoint||!library||active.current||disabled)return;
   try{
     const existing=id?library.entries.find(e=>e.id===id):null;
     if(id&&!existing)return;
     const label=existing?.name??name;
     const entry=createExperimentLibraryEntry(id??crypto.randomUUID(),label,new Date().toISOString(),checkpoint,manifest);
     if(existing&&!window.confirm("Přepsat uložený checkpoint "+existing.name+"?"))return;
     change({action:"save",entry,...(id?{replaceId:id}:{})},"Checkpoint uložen do knihovny.");
   }catch{setMessage("Zadej název 1–80 znaků a použij kompatibilní checkpoint do 4 MiB.");}
 }
 function download(json:string){
   const url=URL.createObjectURL(new Blob([json],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-library-checkpoint.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-experiment-library aria-label="Knihovna experimentů" className="space-y-2 rounded-lg border border-[var(--border)] p-3">
   <h4 className="text-sm font-semibold">Knihovna experimentů</h4>
   <p className="text-xs text-[var(--muted)]">Až 8 uložených checkpointů, celkem nejvýše 16 MiB jejich JSON obsahu. Pouze ruční uložení; data jsou v IndexedDB tohoto prohlížeče a adresy aplikace, ne v záloze FinanceOS. Nejsou šifrována aplikací; prohlížeč je může odstranit. Používej neutrální názvy a exportuj důležité soubory.</p>
   <button type="button" className="finance-action" disabled={busy||disabled} onClick={()=>void perform(readExperimentLibrary,"Knihovna načtena.")}>Načíst knihovnu experimentů</button>
   {library?<div className="space-y-2">
     <p className="text-xs">Uloženo {library.entries.length}/{MAX_LIBRARY_ENTRIES}</p>
     <label className="block text-xs">Název uloženého experimentu<input className="finance-field mt-1 w-full" aria-label="Název uloženého experimentu" value={name} maxLength={80} disabled={busy||disabled} onChange={e=>setName(e.target.value)}/></label>
     <button type="button" className="finance-action" disabled={busy||disabled||!checkpoint||!name.trim()||library.entries.length>=MAX_LIBRARY_ENTRIES} onClick={()=>save()}>Uložit nový experiment</button>
     {library.entries.map(e=><div key={e.id} data-ai-library-entry className="space-y-1 rounded border border-[var(--border)] p-2 text-xs">
       <p className="font-semibold break-words">{e.name}</p><p>{new Date(e.savedAt).toLocaleString("cs-CZ")} · {Math.ceil(new TextEncoder().encode(e.checkpointJson).length/1024)} KiB</p>
       <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy||disabled} onClick={()=>onOpen(new File([e.checkpointJson],"checkpoint.json",{type:"application/json"}))}>Otevřít uložený experiment</button>
       <button type="button" className="finance-action" disabled={busy||disabled||!checkpoint} onClick={()=>save(e.id)}>Přepsat uložený experiment</button>
       <button type="button" className="finance-action" disabled={busy||disabled} onClick={()=>download(e.checkpointJson)}>Exportovat uložený experiment</button>
       <button type="button" className="finance-action" disabled={busy||disabled} onClick={()=>{if(window.confirm("Smazat uložený checkpoint "+e.name+"?"))change({action:"delete",id:e.id},"Experiment smazán z knihovny.");}}>Smazat uložený experiment</button></div>
     </div>)}
   </div>:null}
   {message?<p role="status" className="text-xs">{message}</p>:null}
 </section>;
}
