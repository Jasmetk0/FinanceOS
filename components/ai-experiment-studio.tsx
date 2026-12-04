"use client";
import {useEffect,useRef,useState} from "react";
import type {compareExperimentStudio} from "@/lib/server/ai-experiment-studio";
type Comparison=ReturnType<typeof compareExperimentStudio>;
const MAX_FILE=500*1024,MAX_BATCH=4*1024*1024;
const reasons:Record<string,string>={"pending-review":"Nedokončené hodnocení","critical-financial-failure":"Kritická finanční chyba","technical-failure":"Technické selhání","below-worst-run-threshold":"Nejslabší běh pod hranicí"};
const outcomes:Record<string,string>={"review-incomplete":"Porovnání zatím nelze uzavřít: chybí ruční hodnocení.","no-eligible-candidate":"Žádný kandidát nesplnil podmínky.","quality-tie":"Shoda kvality; bez předběžného vítěze.","provisional-preference":"Předběžná preference podle vývojového benchmarku."};
const percent=(value:number|null)=>value===null?"Nedokončeno":value.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function AiExperimentStudio(){
 const [files,setFiles]=useState<File[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[result,setResult]=useState<Comparison|null>(null);
 const active=useRef<AbortController|null>(null);
 const input=useRef<HTMLInputElement|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 function choose(next:File[]){
   if(active.current)return;
   setResult(null);setMessage("");
   if(next.length<4||next.length>30||next.some(f=>!f.size||f.size>MAX_FILE)||next.reduce((n,f)=>n+f.size,0)>MAX_BATCH){
     setFiles([]);if(input.current)input.current.value="";
     if(next.length)setMessage("Vyber 4–30 JSON reportů, každý do 500 KiB, celkem nejvýše 4 MiB.");
     return;
   }
   setFiles(next);
 }
 async function compare(){
   if(files.length<4||active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setResult(null);setMessage("");
   try{
     const bundles:unknown[]=[];
     for(const file of files){
       bundles.push(JSON.parse(await file.text()) as unknown);
       if(controller.signal.aborted)return;
     }
     const body=JSON.stringify({bundles});
     if(new TextEncoder().encode(body).length>MAX_BATCH)throw Error("Too large");
     const response=await fetch("/api/analyst/experiment-studio",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid batch");
     const data=await response.json() as Comparison;
     if(data.schema!=="financeos-model-selection-v1"||!Array.isArray(data.results)||!Object.hasOwn(outcomes,data.outcome))throw Error("Invalid response");
     if(active.current===controller){setResult(data);setMessage("Porovnání reportů dokončeno.");}
   }catch{if(active.current===controller)setMessage("Sadu nelze ověřit. Použij stejný benchmark a instrukce, rozdílné reporty, doložené digesty a stejný počet opakování každého modelu.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function exportResult(){
   if(!result)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-model-comparison.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-experiment-studio aria-label="Model Experiment Studio" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="text-sm font-semibold">Model Experiment Studio</h3>
   <p className="text-xs text-[var(--muted)]">Importuj společně exportované JSON balíčky jednotlivých běhů z Experiment Runneru nebo Evaluation Studia. Dva až šest modelů, stejná dvě až pět opakování a stejné instrukce. Hodnocení dokonči v Evaluation Studiu a znovu importuj aktualizované soubory. Tento přehled nespouští model, nekontroluje úplnost původního manifestu a nic neukládá na server.</p>
   <label className="block text-xs">Balíčky modelových experimentů<input ref={input} aria-label="Import experimentálních běhů" type="file" multiple accept=".json,application/json" disabled={busy} className="finance-field mt-1 w-full" onChange={e=>choose(Array.from(e.target.files??[]))}/></label>
   {files.length?<details><summary className="cursor-pointer text-xs">Vybrané soubory ({files.length})</summary><ul className="text-xs">{files.map((file,i)=><li className="break-all" key={i}>{file.name}</li>)}</ul></details>:null}
   <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy||files.length<4} onClick={()=>void compare()}>Porovnat experimenty</button><button type="button" className="finance-action" disabled={busy||!files.length} onClick={()=>choose([])}>Vymazat porovnání</button></div>
   {message?<p role="status" className="text-xs">{message}</p>:null}
   {result?<div data-ai-experiment-result className="space-y-3">
     <p className="text-xs">{result.suite} · {result.prompt?.id} · {result.repeats} opakování na model. Hranice nejslabšího běhu: {result.policy.minPassRatePct} %.</p>
     <p className="font-semibold text-sm">{outcomes[result.outcome]}</p>
     {result.preferred?<p data-ai-experiment-preferred className="text-sm break-all">Předběžný kandidát: {result.preferred.model}</p>:null}
     <div className="overflow-x-auto"><table className="w-full text-xs text-left"><caption className="font-semibold text-left">Porovnání kandidátů</caption><thead><tr>{["Model","Úspěšnost","Nejslabší běh","Kritické","Technické","Nehodnoceno","Medián běhů (ms)","Podmínky"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead><tbody>{result.results.map(c=><tr data-ai-experiment-candidate={c.model} key={c.declaredDigest} className="border-t border-[var(--border)]"><td className="p-2 break-all">{c.model}</td><td className="p-2">{percent(c.passRatePct)}</td><td className="p-2">{percent(c.worstPassRatePct)}</td><td className="p-2">{c.critical}</td><td className="p-2">{c.technical}</td><td className="p-2">{c.pending}</td><td className="p-2">{c.medianOfRunMedianLatencyMs??"—"}</td><td className="p-2">{c.eligible?"Splněny":c.reasons.map(r=>reasons[r]??r).join("; ")}</td></tr>)}</tbody></table></div>
     {result.results.map(c=><details key={c.declaredDigest}><summary className="cursor-pointer text-xs font-semibold">{c.model} – jednotlivá témata</summary><p className="break-all text-xs text-[var(--muted)]">Deklarovaný digest: {c.declaredDigest}</p><div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr>{["Téma","Splněno","Nesplněno","Kritické","Technické","Nehodnoceno"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead><tbody>{c.topics.map(t=><tr key={t.topic} className="border-t border-[var(--border)]"><td className="p-2">{t.topic}</td><td className="p-2">{t.passed}/{t.cases}</td><td className="p-2">{t.failed}</td><td className="p-2">{t.critical}</td><td className="p-2">{t.technical}</td><td className="p-2">{t.pending}</td></tr>)}</tbody></table></div></details>)}
     <p className="text-xs text-[var(--muted)]">Importované digesty a verdikty nejsou autentizované. Rychlost je popisná, nikoli rozhodovací kritérium. Výsledek neprokazuje nezávislou generalizaci ani kompatibilitu checkpointu pro trénování. Nic automaticky nenasazuje.</p>
     <button type="button" className="finance-action" onClick={exportResult}>Exportovat porovnání</button>
   </div>:null}
 </section>;
}
