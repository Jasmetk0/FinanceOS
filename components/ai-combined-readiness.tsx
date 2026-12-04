"use client";
import {useEffect,useRef,useState} from "react";
import type {assessCombinedReadiness} from "@/lib/server/ai-combined-readiness";
type Result=ReturnType<typeof assessCombinedReadiness>;
const labels:Record<string,string>={"development-screen":"Vývojová kritéria","holdout-review":"Úplné hodnocení holdoutu","holdout-pass-rate":"Nejméně 90 % správných odpovědí adaptéru","holdout-critical":"Žádná kritická chyba adaptéru","holdout-technical":"Žádné technické selhání adaptéru","holdout-regressions":"Žádná regrese dříve správné odpovědi"};
const pct=(n:number|null)=>n===null?"Nedokončeno":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function AiCombinedReadiness({development,trainingReport}:{development:unknown;trainingReport:unknown}){
 const [files,setFiles]=useState<{manifest?:File;base?:File;adapter?:File}>({}),[result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 async function assess(){
   if(!files.manifest||!files.base||!files.adapter||active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setResult(null);setMessage("");
   async function read(file:File,max:number){if(!file.size||file.size>max)throw Error("Invalid file");return JSON.parse(await file.text()) as unknown;}
   try{
     const body=JSON.stringify({development,holdout:{trainingReport,manifest:await read(files.manifest,64*1024),base:await read(files.base,512*1024),adapter:await read(files.adapter,512*1024)}});
     if(controller.signal.aborted)return;
     if(new TextEncoder().encode(body).length>6*1024*1024)throw Error("Too large");
     const response=await fetch("/api/analyst/combined-readiness",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid evidence");
     const data=await response.json() as Result;
     if(data.schema!=="financeos-combined-readiness-v1"||data.deployable!==false||!Array.isArray(data.checks)||!Array.isArray(data.productionBlockers))throw Error("Invalid response");
     if(active.current===controller){setResult(data);setMessage("Společná kontrola dokončena.");}
   }catch{if(active.current===controller)setMessage("Společnou kontrolu nelze ověřit. Použij původní holdout stejné generace a oba odpovídající hodnocené balíčky.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function save(){
   if(!result)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-combined-readiness.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-combined-readiness aria-label="Společná kontrola modelu" className="space-y-2 border-t border-[var(--border)] pt-2">
   <h5 className="font-semibold">Společná kontrola modelu</h5>
   <p>Server znovu ověří původní vývojové podklady a samostatný holdout stejné generace. Použij balíčky z Holdout Review Studia a původní manifest, nikoli export souhrnu. Nejde o povolení k nasazení.</p>
   {([{key:"manifest",label:"Manifest holdoutu pro společnou kontrolu"},{key:"base",label:"Základ holdoutu pro společnou kontrolu"},{key:"adapter",label:"Adaptér holdoutu pro společnou kontrolu"}] as const).map(f=><label key={f.key} className="block">{f.label}<input aria-label={f.label} type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{setFiles(old=>({...old,[f.key]:e.target.files?.[0]}));setResult(null);setMessage("");}}/></label>)}
   <button type="button" className="finance-action" disabled={busy||!files.manifest||!files.base||!files.adapter} onClick={()=>void assess()}>Prověřit oba benchmarky</button>
   {result?<div data-ai-combined-result className="space-y-2">
     <p className="font-semibold">{result.syntheticScreensPassed?"Obě syntetické kontroly splněny":"Syntetické kontroly nesplněny"}</p>
     <div className="grid gap-2 sm:grid-cols-2">{([{name:"Vývojový benchmark",metrics:result.development.metrics},{name:"Kontrolní holdout",metrics:result.holdout.metrics}]).map(s=><div key={s.name} className="rounded-lg border border-[var(--border)] p-2"><p className="font-semibold">{s.name}</p><p>{s.metrics.compared}/{s.metrics.cases} posouzených párů</p><p>Úspěšnost: {pct(s.metrics.basePassRatePct)} → {pct(s.metrics.adapterPassRatePct)}</p><p>Kritické: {s.metrics.adapterCritical} · technické: {s.metrics.adapterTechnical} · regrese: {s.metrics.regressed}</p></div>)}</div>
     <ul className="space-y-1">{result.checks.map(c=><li key={c.id}>{c.passed?"Splněno":"Nesplněno"} · {labels[c.id]??c.id}</li>)}</ul>
     {result.development.blockers.length?<p>Nesplněné vývojové kontroly: {result.development.blockers.join(", ")}</p>:null}
     <p className="font-semibold">Produkční nasazení zůstává blokováno.</p>
     <p>Stále je nutný slepý externí test, ověření skutečného runtime a explicitní schválení. Výsledky obou sad se neslučují do jednoho skóre.</p>
     <button type="button" className="finance-action" onClick={save}>Exportovat společnou kontrolu</button>
   </div>:null}
   {message?<p role="status">{message}</p>:null}
 </section>;
}
