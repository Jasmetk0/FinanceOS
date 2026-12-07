"use client";
import {useEffect,useRef,useState} from "react";
import type {compareSweepCenter} from "@/lib/server/ai-sweep-center";
type Result=ReturnType<typeof compareSweepCenter>;
const variants=[{id:"baseline",label:"A – Výchozí",rank:8,epochs:1,rate:0.0001},{id:"lower-learning-rate",label:"B – Nižší learning rate",rank:8,epochs:1,rate:0.00005},{id:"higher-rank",label:"C – Vyšší rank",rank:16,epochs:1,rate:0.0001},{id:"second-epoch",label:"D – Dvě epochy",rank:8,epochs:2,rate:0.0001}] as const;
const fields=[{id:"trainingReport",label:"Report trénování",max:512*1024},{id:"manifest",label:"Manifest vývojového běhu",max:64*1024},{id:"base",label:"Hodnocený základ",max:512*1024},{id:"adapter",label:"Hodnocený adaptér",max:512*1024}] as const;
const reasons:Record<string,string>={"complete-review":"Neúplné hodnocení","pass-rate":"Úspěšnost pod 90 % nebo neznámá","critical":"Kritická chyba","technical":"Technické selhání","regressions":"Zhoršená odpověď","improvements":"Žádné prokázané zlepšení","incomplete-review":"Některá varianta není úplně hodnocena","base-reference-inconsistent":"Referenční odpovědi nebo jejich verdikty se liší","no-eligible-variant":"Žádná varianta nesplňuje vývojová kritéria"};
const fmt=(n:number|null)=>n===null?"Nedokončeno":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const title=(id:string)=>variants.find(v=>v.id===id)?.label??id;
export function AiSweepCenter({datasetHash}:{datasetHash:string}){
 const [review,setReview]=useState<File|null>(null),[files,setFiles]=useState<Record<string,File|undefined>>({}),[result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 const ready=!!review&&variants.every(v=>fields.every(f=>!!files[v.id+":"+f.id]));
 async function compare(){
   if(!review||!ready||active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setResult(null);setMessage("");
   async function read(file:File,max:number){if(!file.size||file.size>max)throw Error("Invalid file");return JSON.parse(await file.text()) as unknown;}
   try{
     const trainingReview=await read(review,256*1024),runs=[];
     for(const v of variants){
       const comparison:Record<string,unknown>={};
       for(const f of fields)comparison[f.id]=await read(files[v.id+":"+f.id]!,f.max);
       runs.push({id:v.id,comparison});
     }
     if(controller.signal.aborted)return;
     const body=JSON.stringify({trainingReview,runs});
     if(new TextEncoder().encode(body).length>4*2*1024*1024+256*1024+4096)throw Error("Too large");
     const response=await fetch("/api/analyst/sweep-center",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid evidence");
     const data=await response.json() as Result;
     if(data.schema!=="financeos-sweep-center-v1"||data.datasetHash!==datasetHash||data.deployable!==false||data.holdoutUsed!==false||data.selection!==null||!Array.isArray(data.rows)||data.rows.length!==4||data.rows.some((r,i)=>r.id!==variants[i].id)||!Array.isArray(data.recommendedCandidates))throw Error("Invalid response");
     if(active.current===controller){setResult(data);setMessage("Porovnání experimentů dokončeno.");}
   }catch{if(active.current===controller)setMessage("Porovnání nelze ověřit. Zkontroluj původní reporty, přesné schválené hodnocení datasetu a všechny čtyři konfigurace.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function save(){
   if(!result)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-sweep-center.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 return <section data-ai-sweep-center aria-label="Centrum trénovacích experimentů" className="space-y-3 rounded-xl border border-[var(--border)] p-3 text-xs">
   <h4 className="text-sm font-semibold">AI Training Experiment Center</h4>
   <p>Porovnej čtyři pevné FP32 LoRA varianty. Importuj původní reporty a manifesty vývojového benchmarku a ručně hodnocené balíčky z Evaluation Studia. Server přepočítá doporučení, nepřebírá cizí souhrn. Bez holdoutu, bez spuštění modelu.</p>
   <details><summary className="cursor-pointer font-semibold">Jednotný lokální workflow</summary><p>Po exportu schváleného hodnocení spusť nejprve preflight v terminálu. Nahraď cesty skutečnými lokálními adresáři; workspace musí být nový. Nepoužívej příkazy bez kontroly paměti a závislostí.</p><code className="block break-all">python training/local_workflow.py preflight --model BASE_MODEL --review REVIEW_JSON --device cpu</code><code className="block break-all mt-1">python training/local_workflow.py start --model BASE_MODEL --review REVIEW_JSON --workspace NEW_WORKSPACE --device cpu --train-confirmed --synthetic-offline-confirmed</code><p>Po dokončení ručně ohodnoť osm balíčků z evaluation/ a ulož je do odpovídajících složek reviewed/. Původní výsledky neměň. Poté:</p><code className="block break-all">python training/local_workflow.py review --model BASE_MODEL --workspace WORKSPACE</code><p>Trénování ani benchmark se nespouštějí z prohlížeče. Holdout zůstává oddělený.</p></details>
   <label className="block">Přesné hodnocení datasetu experimentu<input aria-label="Hodnocení datasetu experimentu" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{setReview(e.target.files?.[0]??null);setResult(null);setMessage("");}}/></label>
   {variants.map(v=><details key={v.id} className="rounded-lg border border-[var(--border)] p-2"><summary className="cursor-pointer font-semibold">{v.label} · rank {v.rank} · {v.epochs} epoch · LR {v.rate} · {fields.filter(f=>files[v.id+":"+f.id]).length}/4 souborů</summary>
     <div className="grid gap-2 sm:grid-cols-2 mt-2">{fields.map(f=><label key={f.id}>{f.label}<input aria-label={v.label+": "+f.label} type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{setFiles(old=>({...old,[v.id+":"+f.id]:e.target.files?.[0]}));setResult(null);setMessage("");}}/></label>)}</div>
   </details>)}
   <p>Podklady: {variants.reduce((n,v)=>n+fields.filter(f=>files[v.id+":"+f.id]).length,0)}/16 reportů + {review?"1":"0"}/1 hodnocení datasetu.</p>
   <button type="button" className="finance-action" disabled={!ready||busy} onClick={()=>void compare()}>Porovnat čtyři experimenty</button>
   {result?<div data-ai-sweep-center-result className="space-y-3">
     <p className="font-semibold">{result.recommendedCandidates.length?"Doporučeno pro další ověření: "+result.recommendedCandidates.map(title).join(", "):"Zatím žádné doporučení"}</p>
     {result.blockers.length?<ul className="list-disc pl-5">{result.blockers.map(b=><li key={b}>{reasons[b]??b}</li>)}</ul>:null}
     <p>Shoda základních odpovědí a verdiktů: {result.baseReferencesConsistent?"ano":"ne"}</p>
     <div className="overflow-x-auto"><table className="w-full text-left"><caption className="font-semibold text-left">Porovnání konfigurací</caption><thead><tr>{["Varianta","Posouzeno","Úspěšnost adaptéru","Kritické / technické","Regrese","Parametry","Validační loss"].map(t=><th key={t} scope="col" className="p-1">{t}</th>)}</tr></thead><tbody>{result.rows.map(r=><tr key={r.id} className="border-t border-[var(--border)]"><td className="p-1">{title(r.id)}</td><td>{r.metrics.compared}/{r.metrics.cases}</td><td>{fmt(r.metrics.adapterPassRatePct)}</td><td>{r.metrics.adapterCritical} / {r.metrics.adapterTechnical}</td><td>{r.metrics.regressed}</td><td>{r.trainableParameters.toLocaleString("cs-CZ")}</td><td>{r.loss.final.toLocaleString("cs-CZ",{maximumFractionDigits:6})}</td></tr>)}</tbody></table></div>
     {result.rows.map(r=><div key={r.id} className="space-y-1">
       <p className="font-semibold">{title(r.id)} · {fmt(r.metrics.adapterPassRatePct)}</p>
       {r.metrics.adapterPassRatePct!==null?<progress aria-label={"Úspěšnost "+title(r.id)} className="w-full" value={r.metrics.adapterPassRatePct} max={100}/>:<p>Úspěšnost nelze zatím určit.</p>}
       <p>{r.blockers.length?r.blockers.map(b=>reasons[b]??b).join(" · "):"Vývojová kritéria splněna"}</p>
       <details><summary className="cursor-pointer">Výsledky podle témat</summary>{r.topics.map(t=><p key={t.topic}>{t.topic}: {fmt(t.adapterPassRatePct)} · zlepšení {t.improved} · regrese {t.regressed}</p>)}</details>
     </div>)}
     <button type="button" className="finance-action" onClick={save}>Exportovat porovnání experimentů</button>
   </div>:null}
   <p className="text-[var(--muted)]">Importované údaje nejsou autentizované. Pro ověření původních adresářů a skutečných souborů používej také select_sweep.py. Loss není správnost odpovědi; žádné automatické nasazení ani ukládání.</p>
   {message?<p role="status">{message}</p>:null}
 </section>;
}
