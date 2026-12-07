"use client";
import {useEffect,useRef,useState} from "react";
import type {compareHoldout} from "@/lib/server/ai-holdout-comparison";
import type {holdoutReviewMaterial} from "@/lib/server/ai-holdout";
type Result=ReturnType<typeof compareHoldout>;
type Material=ReturnType<typeof holdoutReviewMaterial>;
type ResponseData={comparison:Result;material:Material};
type Side="base"|"adapter";
type Verdict=Result["rows"][number]["baseVerdict"];
type EditableVerdict=Exclude<Verdict,"technical-failure">;
type Bundle={review:{cases:{id:string;verdict:Verdict;note:string}[]}};
type Source={trainingReport:unknown;manifest:unknown;base:Bundle;adapter:Bundle};
const labels:Record<Verdict,string>={pending:"Nehodnoceno",pass:"Splněno",fail:"Nesplněno","critical-failure":"Kritická chyba","technical-failure":"Technické selhání"};
const pct=(n:number|null)=>n===null?"Nedokončeno":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
function saveJson(name:string,value:unknown){
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+"\n"],{type:"application/json"}));
 try{const a=document.createElement("a");a.href=url;a.download=name;a.click();}
 finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
function SideReview({side,row,busy,onDecision}:{side:Side;row:Result["rows"][number];busy:boolean;onDecision:(verdict:EditableVerdict,note:string)=>void}){
 const title=side==="base"?"Základ":"Adaptér",verdict=side==="base"?row.baseVerdict:row.adapterVerdict;
 const summary=side==="base"?row.baseSummary:row.adapterSummary,originalNote=side==="base"?row.baseNote:row.adapterNote;
 const missing=side==="base"?row.baseMissingMarkers:row.adapterMissingMarkers;
 const [note,setNote]=useState(originalNote);
 const validNote=note.length<=500&&!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(note);
 return <section className="space-y-2 rounded-lg border border-[var(--border)] p-2 min-w-0" aria-label={"Hodnocení: "+title}>
   <h6 className="font-semibold">{title} · {labels[verdict]}</h6>
   <p className="whitespace-pre-wrap break-words">{summary??"Technické selhání – žádná platná odpověď."}</p>
   {missing.length?<p>Chybějící číselné značky (pouze upozornění): {missing.map(m=>m.label+" "+m.value+" "+m.unit).join("; ")}</p>:null}
   {verdict==="technical-failure"?<p>Technické selhání nelze přepsat.</p>:<>
     <label className="block">Poznámka ({title})<input aria-label={"Poznámka "+title} className="finance-field mt-1 w-full" maxLength={500} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
     <div className="flex flex-wrap gap-2">{(["pass","fail","critical-failure","pending"] as const).map(v=><button key={v} type="button" className="finance-action" aria-label={title+": "+labels[v]} disabled={busy||!validNote||((v==="fail"||v==="critical-failure")&&!note.trim())} onClick={()=>onDecision(v,note)}>{labels[v]}</button>)}</div>
   </>}
 </section>;
}
export function AiHoldoutStudio({trainingReport}:{trainingReport:unknown}){
 const [files,setFiles]=useState<{manifest?:File;base?:File;adapter?:File}>({}),[data,setData]=useState<ResponseData|null>(null),[source,setSource]=useState<Source|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[index,setIndex]=useState(0);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 async function validate(produce:()=>Promise<Source>,loading=false){
   if(active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setMessage("");
   try{
     const raw=await produce(),body=JSON.stringify(raw);
     if(controller.signal.aborted)return;
     if(new TextEncoder().encode(body).length>2*1024*1024)throw Error("Too large");
     const response=await fetch("/api/analyst/holdout-review",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body,signal:controller.signal});
     if(!response.ok)throw Error("Invalid holdout");
     const value=await response.json() as ResponseData;
     if(value.comparison?.schema!=="financeos-holdout-comparison-v1"||value.comparison.deployable!==false||value.comparison.trainingEligible!==false||value.material?.schema!=="financeos-holdout-review-material-v1"||value.material.trainingEligible!==false||value.material.fingerprint!==value.comparison.fingerprint||!Array.isArray(value.comparison.rows)||!Array.isArray(value.material.cases)||value.comparison.rows.length!==10||value.material.cases.length!==10||value.material.cases.some((c,i)=>c.id!==value.comparison.rows[i].id))throw Error("Invalid response");
     if(active.current!==controller)return;
     setSource(raw);setData(value);if(loading)setIndex(0);
     setMessage(loading?"Kontrolní běh načten.":"Hodnocení ověřeno.");
   }catch{if(active.current===controller)setMessage("Podklady nebo hodnocení nelze ověřit. Poslední ověřený stav zůstává zachován.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 function load(){
   const {manifest,base,adapter}=files;if(!manifest||!base||!adapter)return;
   async function read(file:File,max:number){if(!file.size||file.size>max)throw Error("Invalid file");return JSON.parse(await file.text()) as unknown;}
   void validate(async()=>({trainingReport,manifest:await read(manifest,64*1024),base:await read(base,512*1024) as Bundle,adapter:await read(adapter,512*1024) as Bundle}),true);
 }
 function decide(side:Side,id:string,verdict:EditableVerdict,note:string){
   if(!source||busy)return;
   void validate(async()=>{
     const next=structuredClone(source),caseRow=next[side].review.cases[index];
     if(caseRow?.id!==id||caseRow.verdict==="technical-failure")throw Error("Invalid decision");
     caseRow.verdict=verdict;caseRow.note=note;return next;
   });
 }
 const result=data?.comparison,row=result?.rows[index],material=data?.material.cases[index];
 return <section data-ai-holdout-studio aria-label="Holdout Review Studio" className="space-y-2 border-t border-[var(--border)] pt-2">
   <h5 className="font-semibold">Holdout Review Studio</h5>
   <p>Samostatný veřejný syntetický test, nikoli slepý externí benchmark. Neupravuj podle něj trénovací data. Importuj originální manifest a oba balíčky stejné generace; hodnocení probíhá výhradně lokálně.</p>
   {([{key:"manifest",label:"Manifest holdoutu"},{key:"base",label:"Balíček základu holdoutu"},{key:"adapter",label:"Balíček adaptéru holdoutu"}] as const).map(f=><label key={f.key} className="block">{f.label}<input aria-label={f.label} type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{setFiles(old=>({...old,[f.key]:e.target.files?.[0]}));setData(null);setSource(null);setIndex(0);setMessage("");}}/></label>)}
   <button type="button" className="finance-action" disabled={busy||!files.manifest||!files.base||!files.adapter} onClick={load}>Načíst holdout</button>
   {result&&row&&material&&source?<div data-ai-holdout-result className="space-y-2">
     <p className="font-semibold">{result.total.compared}/{result.total.cases} posouzených párů · lepší {result.total.improved} · horší {result.total.regressed}</p>
     <p>Úspěšnost: {pct(result.total.basePassRatePct)} → {pct(result.total.adapterPassRatePct)} · kritické {result.total.baseCritical} → {result.total.adapterCritical} · technické {result.total.baseTechnical} → {result.total.adapterTechnical}</p>
     <div className="overflow-x-auto"><table className="w-full text-left"><caption className="text-left font-semibold">Výsledky témat</caption><thead><tr>{["Téma","Posouzeno","Lepší","Horší"].map(t=><th key={t} scope="col">{t}</th>)}</tr></thead><tbody>{result.topics.map(t=><tr key={t.topic}><td>{t.topic}</td><td>{t.compared}/{t.cases}</td><td>{t.improved}</td><td>{t.regressed}</td></tr>)}</tbody></table></div>
     <label className="block">Kontrolní případ<select aria-label="Kontrolní případ" className="finance-field mt-1 w-full" disabled={busy} value={index} onChange={e=>setIndex(Number(e.target.value))}>{result.rows.map((r,i)=><option key={r.id} value={i}>{i+1}. {r.id} · {r.outcome}</option>)}</select></label>
     <button type="button" className="finance-action" disabled={busy||!result.rows.some(r=>r.outcome==="pending")} onClick={()=>setIndex(result.rows.findIndex(r=>r.outcome==="pending"))}>Další nehodnocený pár</button>
     <p className="font-semibold break-words">{material.handoff.customQuestion??material.handoff.question.text}</p>
     <details><summary className="cursor-pointer">Přesné syntetické podklady</summary>{material.handoff.evidence.map(e=><p key={e.id} className="break-words">{e.title}: {e.detail}</p>)}</details>
     <p className="font-semibold">Podmínky správnosti</p><ul className="list-disc pl-5">{material.rubric.map(t=><li key={t}>{t}</li>)}</ul>
     <p className="font-semibold">Kritické chyby, kterým se musí odpověď vyhnout</p><ul className="list-disc pl-5">{material.critical.map(t=><li key={t}>{t}</li>)}</ul>
     <div className="grid gap-2 sm:grid-cols-2">{(["base","adapter"] as const).map(side=><SideReview key={row.id+side+(side==="base"?row.baseVerdict+row.baseNote:row.adapterVerdict+row.adapterNote)} side={side} row={row} busy={busy} onDecision={(v,n)=>decide(side,row.id,v,n)}/>)}</div>
     <p>Poznámky se ukládají jen stisknutím verdiktu. Exportuj ověřené balíčky před opuštěním stránky. Žádné automatické skórování, trénování ani nasazení.</p>
     <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={busy} onClick={()=>saveJson("base-bundle.json",source.base)}>Exportovat základ holdoutu</button><button type="button" className="finance-action" disabled={busy} onClick={()=>saveJson("adapter-bundle.json",source.adapter)}>Exportovat adaptér holdoutu</button><button type="button" className="finance-action" disabled={busy} onClick={()=>saveJson("financeos-holdout-comparison.json",result)}>Exportovat analýzu holdoutu</button></div>
   </div>:null}
   {message?<p role="status">{message}</p>:null}
 </section>;
}
