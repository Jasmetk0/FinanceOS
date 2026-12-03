"use client";
import {useEffect,useRef,useState} from "react";
import type {StudioBundle} from "@/lib/server/ai-evaluation-studio";
type Source={modelDigest:string;report:StudioBundle["report"]};
const MAX_FILE_BYTES=500*1024;
const decisions=[["pending","Nehodnoceno"],["pass","Splněno"],["fail","Nesplněno"],["critical-failure","Kritická chyba"]] as const;
function downloadJson(value:unknown,filename:string){
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+"\n"],{type:"application/json"}));
 try{const a=document.createElement("a");a.href=url;a.download=filename;a.click();}
 finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
function score(bundle:StudioBundle){
 const count=(verdict:string)=>bundle.review.cases.filter(c=>c.verdict===verdict).length;
 const passed=count("pass"),pending=count("pending");
 return {passed,pending,failed:count("fail"),critical:count("critical-failure"),technical:count("technical-failure"),rate:pending?null:100*passed/bundle.report.caseCount};
}
export function AiEvaluationStudio({sources}:{sources:Source[]}){
 const [entries,setEntries]=useState<StudioBundle[]>([]),[selected,setSelected]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 const entry=entries[selected];
 async function request(payload:unknown,onSuccess:(bundle:StudioBundle)=>void){
   if(active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setMessage("");
   try{
     const body=JSON.stringify(payload);if(new TextEncoder().encode(body).length>512*1024)throw Error("Too large");
     const response=await fetch("/api/analyst/evaluation-studio",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid report");
     const data=await response.json() as {bundle:StudioBundle};
     if(data.bundle?.schema!=="financeos-evaluation-studio-v1"||!Array.isArray(data.bundle.report?.results)||!Array.isArray(data.bundle.review?.cases))throw Error("Invalid response");
     if(active.current===controller)onSuccess(data.bundle);
   }catch{if(active.current===controller)setMessage("Report nebo hodnocení nelze ověřit. Zkontroluj verzi benchmarku a velikost souboru.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function add(bundle:StudioBundle){
   const existing=entries.findIndex(e=>e.review.reportHash===bundle.review.reportHash&&e.modelDigest===bundle.modelDigest);
   if(existing>=0){
     if(!window.confirm("Tento běh už je otevřený. Nahradit jeho hodnocení?"))return;
     setEntries(old=>old.map((e,i)=>i===existing?bundle:e));setSelected(existing);
   }else{
     if(entries.length>=6){setMessage("Studio má otevřeno šest běhů. Exportuj a odeber některý z nich.");return;}
     setEntries(old=>[...old,bundle]);setSelected(entries.length);
   }
   setMessage("Report načten do studia.");
 }
 async function importFile(file:File){
   if(active.current||file.size>MAX_FILE_BYTES){setMessage("Soubor je příliš velký nebo právě probíhá kontrola.");return;}
   try{const raw:unknown=JSON.parse(await file.text());await request({action:"validate",bundle:raw},add);}
   catch{setMessage("Neplatný JSON soubor.");}
 }
 function change(index:number,verdict:string){
   if(busy||!entry||!decisions.some(d=>d[0]===verdict)||entry.review.cases[index]?.verdict==="technical-failure")return;
   setEntries(old=>old.map((e,i)=>i!==selected?e:{...e,review:{...e.review,cases:e.review.cases.map((c,j)=>j===index?{...c,verdict}:c)}}));
 }
 function exportFile(kind:"bundle"|"report"|"review"){
   if(!entry)return;
   void request({action:"validate",bundle:entry},bundle=>{
     const file="financeos-eval-"+bundle.report.model.replace(/[^a-zA-Z0-9._-]/g,"-")+"-"+bundle.report.prompt.id+"-"+bundle.review.reportHash.slice(0,12);
     downloadJson(kind==="bundle"?bundle:kind==="report"?bundle.report:bundle.review,file+"-"+kind+".json");
     setMessage("Soubor připraven ke stažení.");
   });
 }
 return <section data-ai-evaluation-studio className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Evaluation Studio">
   <h3 className="text-sm font-semibold">Evaluation Studio</h3>
   <p className="text-xs text-[var(--muted)]">Ruční posouzení fiktivních odpovědí. Splněno znamená všechna kritéria a žádnou kritickou chybu. Technické selhání nelze přepsat. Exportuj soubor před opuštěním stránky; nic se automaticky neukládá. Import ověřuje formát a konzistenci, nikoli původ výsledků nebo správnost lidského hodnocení.</p>
   <div className="flex flex-wrap gap-2">{sources.map((s,i)=><button key={i} type="button" className="finance-action" disabled={busy} onClick={()=>void request({action:"prepare",...s},add)}>Otevřít běh {i+1}: {s.report.model} / {s.report.prompt.id}</button>)}</div>
   <label className="block text-xs">Načíst uložený report s hodnocením (JSON)<input aria-label="Import evaluačního reportu" type="file" accept=".json,application/json" disabled={busy} className="finance-field mt-1 w-full" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void importFile(file);}}/></label>
   {entries.length?<div className="space-y-2">
     <label className="block text-xs">Otevřený běh<select aria-label="Otevřený evaluační běh" className="finance-field mt-1 w-full" value={selected} disabled={busy} onChange={e=>setSelected(Number(e.target.value))}>{entries.map((b,i)=><option key={i} value={i}>{i+1}. {b.report.model} / {b.report.prompt.id} / {b.review.reportHash.slice(0,8)}</option>)}</select></label>
     <button type="button" className="finance-action" disabled={busy} onClick={()=>{if(window.confirm("Odebrat otevřený běh z paměti? Neexportované hodnocení se ztratí.")){setEntries(old=>old.filter((_,i)=>i!==selected));setSelected(0);}}}>Odebrat otevřený běh</button>
     <div className="overflow-x-auto"><table className="w-full text-xs text-left"><caption className="text-left font-semibold">Ruční porovnání otevřených běhů</caption><thead><tr>{["Běh","Splněno","Kritické","Technické","Nehodnoceno","Úspěšnost"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead><tbody>{entries.map((b,i)=>{const s=score(b);return <tr key={i} className="border-t border-[var(--border)]"><td className="p-2">{i+1}. {b.report.model} / {b.report.prompt.id}</td><td className="p-2">{s.passed}/{b.report.caseCount}</td><td className="p-2">{s.critical}</td><td className="p-2">{s.technical}</td><td className="p-2">{s.pending}</td><td className="p-2">{s.rate===null?"Nedokončeno":s.rate.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %"}</td></tr>;})}</tbody></table></div>
   </div>:null}
   {entry?<div className="space-y-3">
     <p className="break-all text-xs text-[var(--muted)]">Evidovaný digest modelu: {entry.modelDigest??"Nedoložen"} · hash reportu: {entry.review.reportHash}</p>
     {entry.report.results.map((c,i)=><div key={c.id} className="space-y-1 rounded-lg border border-[var(--border)] p-2 text-xs">
       <p className="font-semibold">{i+1}. {c.id} · {c.latencyMs} ms</p><p className="whitespace-pre-wrap break-words">{c.summary??"Technické selhání"}</p>
       {c.markers.map(m=><p key={m.label}>Číselná značka: {m.label} {m.value} {m.unit==="CZK"?"Kč":"%"} · {m.present?"nalezena":"nenalezena"}</p>)}
       {c.rubric.map((x,j)=><p key={j}>Kritérium: {x}</p>)}{c.critical.map((x,j)=><p key={j}>Kritické: {x}</p>)}
       <label className="block">Hodnocení<select aria-label={"Hodnocení "+c.id} className="finance-field mt-1 w-full" value={entry.review.cases[i].verdict} disabled={busy||c.transport==="invalid"} onChange={e=>change(i,e.target.value)}>{c.transport==="invalid"?<option value="technical-failure">Technické selhání</option>:decisions.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
     </div>)}
     <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy} onClick={()=>exportFile("bundle")}>Exportovat report s hodnocením</button><button type="button" className="finance-action" disabled={busy} onClick={()=>exportFile("report")}>Exportovat report pro CLI</button><button type="button" className="finance-action" disabled={busy} onClick={()=>exportFile("review")}>Exportovat hodnocení pro CLI</button></div>
   </div>:null}
   {message?<p role="status" className="text-xs">{message}</p>:null}
 </section>;
}
