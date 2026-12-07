"use client";
import {useEffect,useRef,useState} from "react";
import {AiTrainingCenter} from "./ai-training-center";
import {AiTrainingResults} from "./ai-training-results";
import {AiModelRegistry} from "./ai-model-registry";
import {AiSweepCenter} from "./ai-sweep-center";
import type {TrainingStudioSnapshot,TrainingStudioReview} from "@/lib/server/ai-training-review-studio";
type Verdict="pending"|"pass"|"fail";
const labels:Record<Verdict,string>={pending:"Nehodnoceno",pass:"Schváleno",fail:"Vyžaduje opravu"};
const maxBytes=256*1024;
const invalidNote=(v:string)=>v.length>500||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v);
function counts(review:TrainingStudioReview){return {passed:review.cases.filter(c=>c.verdict==="pass").length,failed:review.cases.filter(c=>c.verdict==="fail").length,pending:review.cases.filter(c=>c.verdict==="pending").length};}
export function AiTrainingReviewStudio(){
 const [snapshot,setSnapshot]=useState<TrainingStudioSnapshot|null>(null),[review,setReview]=useState<TrainingStudioReview|null>(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[topic,setTopic]=useState("all"),[split,setSplit]=useState("all"),[status,setStatus]=useState("all"),[selected,setSelected]=useState("");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 const rows=snapshot?.rows.map((row,index)=>({row,index})).filter(({row,index})=>(topic==="all"||row.topic===topic)&&(split==="all"||row.split===split)&&(status==="all"||review?.cases[index]?.verdict===status))??[];
 const current=rows.find(x=>x.row.id===selected)??rows[0];
 const decision=current?review?.cases[current.index]:undefined;
 const progress=review?counts(review):null;
 function resetFilters(){setTopic("all");setSplit("all");setStatus("all");setSelected("");}
 async function task(work:(signal:AbortSignal)=>Promise<void>){
   if(active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setMessage("");
   try{await work(controller.signal);}
   catch{if(active.current===controller)setMessage("Trénovací sadu nebo hodnocení nelze ověřit. Zkontroluj verzi, poznámky a velikost souboru.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function load(){
   if(snapshot&&!window.confirm("Načíst čisté hodnocení? Neexportované změny se ztratí."))return;
   void task(async signal=>{
     const response=await fetch("/api/analyst/training-review",{cache:"no-store",signal});
     if(!response.ok)throw Error("Unavailable");
     const data=await response.json() as TrainingStudioSnapshot;
     if(data.schema!=="financeos-training-studio-v1"||!Array.isArray(data.rows)||!data.rows.length||data.review?.datasetHash!==data.datasetHash||data.review.cases.length!==data.rows.length||
       data.rows.some((r,i)=>r.id!==data.review.cases[i].id||r.exampleHash!==data.review.cases[i].exampleHash||data.review.cases[i].verdict!=="pending"))throw Error("Invalid snapshot");
     if(signal.aborted)return;
     setSnapshot(data);setReview(data.review);resetFilters();setMessage("Trénovací sada načtena.");
   });
 }
 function edit(patch:{verdict?:Verdict;note?:string}){
   if(!current||!decision||!review||busy)return;
   if(patch.note!==undefined&&(invalidNote(patch.note)))return;
   if(patch.verdict==="fail"&&!decision.note.trim())return;
   const next={...decision,...patch,...(patch.note!==undefined?{verdict:"pending"}:{})};
   setReview({...review,cases:review.cases.map((c,i)=>i===current.index?next:c)});
   setMessage("");
 }
 async function checked(raw:unknown,signal:AbortSignal){
   const body=JSON.stringify(raw);
   if(new TextEncoder().encode(body).length>maxBytes)throw Error("Too large");
   const response=await fetch("/api/analyst/training-review",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal});
   if(!response.ok)throw Error("Invalid review");
   const data=await response.json() as {review:TrainingStudioReview;summary:{datasetHash:string;allExamplesMarkedPass:boolean}};
   if(!snapshot||data.review?.datasetHash!==snapshot.datasetHash||data.summary?.datasetHash!==snapshot.datasetHash||!Array.isArray(data.review.cases)||data.review.cases.length!==snapshot.rows.length||
      data.review.cases.some((c,i)=>c.id!==snapshot.rows[i].id||c.exampleHash!==snapshot.rows[i].exampleHash))throw Error("Wrong dataset");
   return data;
 }
 function importFile(file:File){
   if(!snapshot||busy||file.size<1||file.size>maxBytes){setMessage("Neplatná velikost hodnocení (limit 256 KiB).");return;}
   if(!window.confirm("Nahradit aktuální hodnocení importovaným souborem?"))return;
   void task(async signal=>{
     const data=await checked(JSON.parse(await file.text()),signal);
     if(signal.aborted)return;
     setReview(data.review);resetFilters();setMessage("Hodnocení načteno a ověřeno.");
   });
 }
 function exportReview(){
   if(!review)return;
   void task(async signal=>{
     const data=await checked(review,signal);
     if(signal.aborted)return;
     const json=JSON.stringify(data.review)+"\n";
     if(new TextEncoder().encode(json).length>maxBytes)throw Error("Review exceeds CLI limit");
     const url=URL.createObjectURL(new Blob([json],{type:"application/json"}));
     try{const a=document.createElement("a");a.href=url;a.download="financeos-training-review-"+data.review.datasetHash.slice(0,12)+".json";a.click();}
     finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
     setMessage(data.summary.allExamplesMarkedPass?"Hodnocení exportováno: všechny příklady označeny jako schválené.":"Rozpracované hodnocení exportováno; trénování zůstává blokováno.");
   });
 }
 function nextPending(){
   const next=rows.find(x=>x.index>(current?.index??-1)&&review?.cases[x.index].verdict==="pending")??rows.find(x=>review?.cases[x.index].verdict==="pending");
   if(next)setSelected(next.row.id);
 }
 return <section data-ai-training-review-studio aria-label="Training Review Studio" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="text-sm font-semibold">Training Review Studio</h3>
   <p className="text-xs text-[var(--muted)]">Posouzení výhradně autorské fiktivní trénovací a validační sady, bez spuštění modelu. Schvaluj každý příklad samostatně podle otázky, podkladů, všech předpokladů a očekávané odpovědi. Číselné značky a fráze jsou pouze pomůcka. Trénování vyžaduje schválení všech příkladů a samostatné potvrzení v CLI. Poznámky neobsahují osobní údaje; nic se automaticky neukládá.</p>
   <button type="button" className="finance-action" disabled={busy} onClick={load}>{snapshot?"Načíst čistou trénovací sadu":"Načíst trénovací sadu"}</button>
   {snapshot&&review&&progress?<div className="space-y-3 text-xs">
     <p className="break-all">{snapshot.manifest.schema} · {snapshot.manifest.train.count} trénovacích / {snapshot.manifest.validation.count} validačních · hash {snapshot.datasetHash}</p>
     <p data-ai-training-progress>Schváleno {progress.passed}/{review.cases.length} · opravit {progress.failed} · nehodnoceno {progress.pending}</p>
     <progress aria-label="Průběh kontroly trénovací sady" className="w-full" value={progress.passed} max={review.cases.length}/>
     <p>{progress.passed===review.cases.length?"Všechna rozhodnutí jsou označena jako schválená; export ještě ověří jejich vazbu na dataset.":"Trénování blokováno: čeká na schválení všech příkladů."}</p>
     <div className="grid gap-2 sm:grid-cols-3">
       <label>Téma<select aria-label="Téma trénovacího příkladu" className="finance-field mt-1 w-full" value={topic} disabled={busy} onChange={e=>{setTopic(e.target.value);setSelected("");}}><option value="all">Všechna</option>{snapshot.topics.map(t=><option key={t.topic} value={t.topic}>{t.topic}</option>)}</select></label>
       <label>Sada<select aria-label="Část trénovací sady" className="finance-field mt-1 w-full" value={split} disabled={busy} onChange={e=>{setSplit(e.target.value);setSelected("");}}><option value="all">Obě</option><option value="train">Trénovací</option><option value="validation">Validační</option></select></label>
       <label>Stav<select aria-label="Stav trénovacího hodnocení" className="finance-field mt-1 w-full" value={status} disabled={busy} onChange={e=>{setStatus(e.target.value);setSelected("");}}><option value="all">Všechny</option>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
     </div>
     <label className="block">Příklad ({rows.length})<select aria-label="Trénovací příklad" className="finance-field mt-1 w-full" value={current?.row.id??""} disabled={busy||!rows.length} onChange={e=>setSelected(e.target.value)}>{!rows.length?<option value="">Žádný</option>:rows.map(({row,index})=><option key={row.id} value={row.id}>{index+1}. {row.id} · {labels[review.cases[index].verdict as Verdict]}</option>)}</select></label>
     {current&&decision?<div data-ai-training-example={current.row.id} className="space-y-2 rounded-lg border border-[var(--border)] p-3">
       <p className="font-semibold">{current.row.family} · {current.row.split}{current.row.boundary?" · hraniční":""}</p>
       <p className="font-semibold">{current.row.question}</p>
       {current.row.evidence.map(e=><div key={e.id} className="space-y-1"><strong>{e.title} · {e.status}</strong><p className="whitespace-pre-wrap break-words">{e.detail}</p></div>)}
       <p className="font-semibold">Očekávaná odpověď</p><p className="whitespace-pre-wrap break-words">{current.row.summary}</p>
       <details><summary className="cursor-pointer">Přesný vstup a výstup trénování</summary><pre className="whitespace-pre-wrap break-all">{current.row.prompt}</pre><pre className="whitespace-pre-wrap break-all">{current.row.expectedAnswer}</pre></details>
       {current.row.markers.map(m=><p key={m.label}>Číselná značka: {m.label} · {m.value} {m.unit==="CZK"?"Kč":"%"}</p>)}
       {current.row.requiredPhrases.map(p=><p key={p}>Očekávaná fráze: {p}</p>)}
       <label className="block">Poznámka (povinná při zamítnutí; změna vrací stav na nehodnoceno)<input aria-label="Poznámka k trénovacímu příkladu" className="finance-field mt-1 w-full" value={decision.note} maxLength={500} disabled={busy} onChange={e=>edit({note:e.target.value})}/></label>
       <p>Aktuální rozhodnutí: {labels[decision.verdict as Verdict]}</p>
       <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy} onClick={()=>edit({verdict:"pass"})}>Schválit příklad</button><button type="button" className="finance-action" disabled={busy||!decision.note.trim()} onClick={()=>edit({verdict:"fail"})}>Vyžaduje opravu</button><button type="button" className="finance-action" disabled={busy} onClick={()=>edit({verdict:"pending"})}>Vrátit k hodnocení</button><button type="button" className="finance-action" disabled={busy||!rows.some(x=>review.cases[x.index].verdict==="pending")} onClick={nextPending}>Další nehodnocený</button></div>
     </div>:<p>Žádný příklad neodpovídá filtru.</p>}
     <label className="block">Import hodnocení (JSON)<input aria-label="Import trénovacího hodnocení" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)importFile(file);}}/></label>
     <button type="button" className="finance-action" disabled={busy} onClick={exportReview}>Exportovat trénovací hodnocení</button>
     <AiTrainingResults datasetHash={snapshot.datasetHash}/>
     <AiModelRegistry datasetHash={snapshot.datasetHash}/>
     <AiSweepCenter key={snapshot.datasetHash} datasetHash={snapshot.datasetHash}/>
     <AiTrainingCenter key={snapshot.datasetHash} datasetHash={snapshot.datasetHash} train={snapshot.manifest.train.count} validation={snapshot.manifest.validation.count} reviewReady={progress.passed===review.cases.length}/>
     <p className="text-[var(--muted)]">Export odpovídá npm run ai:dataset-review. Ani všechny schválené příklady neprokazují nezávislou odbornou kontrolu; studio nikdy nespouští trénování.</p>
   </div>:null}
   {message?<p role="status" className="text-xs">{message}</p>:null}
 </section>;
}
