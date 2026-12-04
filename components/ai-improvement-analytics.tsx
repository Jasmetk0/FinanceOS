"use client";
import {useEffect,useRef,useState} from "react";
import {AiReleaseGate} from "./ai-release-gate";
import type {compareAdapterImprovement} from "@/lib/server/ai-improvement-analytics";
type Result=ReturnType<typeof compareAdapterImprovement>;
const labels:Record<string,string>={pending:"Nehodnoceno",improved:"Zlepšení",regressed:"Zhoršení","both-pass":"Oba prošly","both-fail":"Oba selhaly",pass:"Splněno",fail:"Nesplněno","critical-failure":"Kritická chyba","technical-failure":"Technické selhání"};
const fmt=(n:number|null,suffix=" %")=>n===null?"Nedokončeno":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+suffix;
export function AiImprovementAnalytics({trainingReport}:{trainingReport:unknown}){
 const [files,setFiles]=useState<{manifest?:File;base?:File;adapter?:File}>({}),[result,setResult]=useState<Result|null>(null),[filter,setFilter]=useState("all"),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [source,setSource]=useState<unknown>(null);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 async function compare(){
   if(!files.manifest||!files.base||!files.adapter||active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setResult(null);setSource(null);setMessage("");
   async function read(file:File,max:number){
     if(!file.size||file.size>max)throw Error("Invalid file");
     return JSON.parse(await file.text()) as unknown;
   }
   try{
     const body=JSON.stringify({trainingReport,manifest:await read(files.manifest,64*1024),base:await read(files.base,512*1024),adapter:await read(files.adapter,512*1024)});
     if(controller.signal.aborted)return;
     if(new TextEncoder().encode(body).length>2*1024*1024)throw Error("Too large");
     const response=await fetch("/api/analyst/adapter-improvement",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid pair");
     const data=await response.json() as Result;
     if(data.schema!=="financeos-adapter-improvement-v1"||data.deployable!==false||!Array.isArray(data.rows)||!Array.isArray(data.topics))throw Error("Invalid response");
     if(active.current===controller){setResult(data);setSource(JSON.parse(body) as unknown);setFilter("all");setMessage("Párová analýza dokončena.");}
   }catch{if(active.current===controller)setMessage("Porovnání nelze ověřit. Použij manifest stejného běhu, odpovídající generaci a oba původní, ručně hodnocené balíčky.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function save(){
   if(!result)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-adapter-improvement.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-improvement-analytics aria-label="AI Improvement Analytics" className="space-y-2 border-t border-[var(--border)] pt-2">
   <h5 className="font-semibold">AI Improvement Analytics</h5>
   <p>Importuj manifest párového PEFT experimentu a jeho oba balíčky po ručním hodnocení v Evaluation Studiu. Kontrola ověří deklarovanou identitu generace a hashe reportů, ne skutečné runtime váhy. Nejde o porovnání s Ollama benchmarkem.</p>
   {([{key:"manifest",label:"Manifest párového experimentu"},{key:"base",label:"Hodnocení základního modelu"},{key:"adapter",label:"Hodnocení adaptéru"}] as const).map(f=><label className="block" key={f.key}>{f.label}<input aria-label={f.label} type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{setFiles(old=>({...old,[f.key]:e.target.files?.[0]}));setResult(null);setSource(null);setMessage("");}}/></label>)}
   <button type="button" className="finance-action" disabled={busy||!files.manifest||!files.base||!files.adapter} onClick={()=>void compare()}>Porovnat základ a adaptér</button>
   {result?<div data-ai-improvement-result className="space-y-2">
     <p className="font-semibold">{result.complete?"Všechny páry posouzeny":"Neúplné hodnocení – bez celkové změny úspěšnosti"}</p>
     <p>{result.total.compared}/{result.total.cases} posouzených párů · zlepšení {result.total.improved} · zhoršení {result.total.regressed} · oba prošly {result.total.bothPass} · oba selhaly {result.total.bothFail}</p>
     <p>Úspěšnost: {fmt(result.total.basePassRatePct)} → {fmt(result.total.adapterPassRatePct)} · změna {fmt(result.total.deltaPctPoints," p. b.")}</p>
     <p>Kritické chyby: {result.total.baseCritical} → {result.total.adapterCritical}; nové mezi posouzenými páry: {result.total.newCritical}. Technické: {result.total.baseTechnical} → {result.total.adapterTechnical}.</p>
     <div className="overflow-x-auto"><table className="w-full text-left"><caption className="font-semibold text-left">Finanční témata</caption><thead><tr>{["Téma","Posouzeno","Lepší","Horší","Změna (p. b.)","Nové kritické"].map(x=><th key={x} scope="col" className="p-1">{x}</th>)}</tr></thead><tbody>{result.topics.map(t=><tr key={t.topic} className="border-t border-[var(--border)]"><td className="p-1">{t.topic}</td><td>{t.compared}/{t.cases}</td><td>{t.improved}</td><td>{t.regressed}</td><td>{fmt(t.deltaPctPoints,"")}</td><td>{t.newCritical}</td></tr>)}</tbody></table></div>
     <label className="block">Filtrovat páry<select aria-label="Filtr párových výsledků" className="finance-field mt-1 w-full" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Všechny</option>{["improved","regressed","both-pass","both-fail","pending"].map(x=><option key={x} value={x}>{labels[x]}</option>)}<option value="critical">Kritické chyby adaptéru</option></select></label>
     {result.rows.filter(r=>filter==="all"||(filter==="critical"?r.adapterVerdict==="critical-failure":r.outcome===filter)).map(r=><details key={r.id} data-ai-improvement-case><summary className="cursor-pointer">{r.id} · {labels[r.outcome]} · {labels[r.baseVerdict]} → {labels[r.adapterVerdict]}</summary><div className="grid gap-2 sm:grid-cols-2"><div><strong>Základ</strong><p className="whitespace-pre-wrap break-words">{r.baseSummary??"Technické selhání"}</p></div><div><strong>Adaptér</strong><p className="whitespace-pre-wrap break-words">{r.adapterSummary??"Technické selhání"}</p></div></div></details>)}
     <p>Jeden vývojový experiment, ne nezávislé měření generalizace. Změny mezi druhy selhání sleduj zvlášť. Hodnocení a původ souborů nejsou autentizované. Žádné automatické nasazení.</p>
     <button type="button" className="finance-action" onClick={save}>Exportovat párovou analýzu</button>
     {source!==null?<AiReleaseGate key={result.baseReviewHash+result.adapterReviewHash} comparison={source}/>:null}
   </div>:null}
   {message?<p role="status">{message}</p>:null}
 </section>;
}
