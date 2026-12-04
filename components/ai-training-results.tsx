"use client";
import {useRef,useState} from "react";
import {parseTrainingResult,comparableTrainingLoss,trainingLossSummary,MAX_TRAINING_REPORT_BYTES,type TrainingResult} from "@/lib/shared/ai-training-results";
const fmt=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:6});
function LossGraph({run}:{run:TrainingResult}){
 const values=[run.validationLossBefore,...run.epochs.flatMap(e=>[e.trainLoss,e.validationLoss])],min=Math.min(...values),max=Math.max(...values);
 const span=Math.max(max-min,0.000001),x=(n:number)=>42+244*n/run.epochs.length,y=(n:number)=>16+112*(max-n)/span;
 const validation=[run.validationLossBefore,...run.epochs.map(e=>e.validationLoss)].map((v,i)=>x(i)+","+y(v)).join(" ");
 const train=run.epochs.map(e=>x(e.epoch)+","+y(e.trainLoss)).join(" ");
 return <svg viewBox="0 0 310 160" role="img" aria-label="Graf trénovací a validační loss" className="w-full max-w-lg">
   <path d="M42 16 V128 H286" fill="none" stroke="currentColor" opacity=".5"/>
   <text x="38" y="16" fontSize="9" textAnchor="end" fill="currentColor">{fmt(max)}</text><text x="38" y="128" fontSize="9" textAnchor="end" fill="currentColor">{fmt(min)}</text>
   <polyline points={validation} fill="none" stroke="#2563eb" strokeWidth="2"/><polyline points={train} fill="none" stroke="#d97706" strokeWidth="2" strokeDasharray="4 3"/>
   {[run.validationLossBefore,...run.epochs.map(e=>e.validationLoss)].map((v,i)=><circle key={i} cx={x(i)} cy={y(v)} r="3" fill="#2563eb"/>)}
   {run.epochs.map(e=><circle key={e.epoch} cx={x(e.epoch)} cy={y(e.trainLoss)} r="3" fill="#d97706"/>)}
   {Array.from({length:run.epochs.length+1},(_,i)=><text key={i} x={x(i)} y="144" fill="currentColor" fontSize="10" textAnchor="middle">{i}</text>)}
   <text x="165" y="158" fill="currentColor" fontSize="9" textAnchor="middle">Epocha (0 = před tréninkem)</text>
 </svg>;
}
export function AiTrainingResults({datasetHash}:{datasetHash:string}){
 const [runs,setRuns]=useState<TrainingResult[]>([]),[selected,setSelected]=useState(0),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const active=useRef(false);
 const run=runs[selected];
 async function load(files:File[]){
   if(active.current)return;
   active.current=true;setBusy(true);setMessage("");
   try{
     if(!files.length||files.length>6||files.some(f=>f.size<1||f.size>MAX_TRAINING_REPORT_BYTES))throw Error("Invalid files");
     const next:TrainingResult[]=[];
     for(const file of files)next.push(parseTrainingResult(JSON.parse(await file.text())));
     setRuns(next);setSelected(0);setMessage("Reporty načteny. Údaje nejsou autentizované.");
   }catch{setMessage("Reporty nelze načíst. Použij 1–6 platných JSON reportů pipeline nebo CPU smoke testu, každý nejvýše 512 KiB.");}
   finally{active.current=false;setBusy(false);}
 }
 return <section data-ai-training-results aria-label="Training Results Studio" className="space-y-3 rounded-xl border border-[var(--border)] p-3 text-xs">
   <h4 className="text-sm font-semibold">Training Results Studio</h4>
   <p className="text-[var(--muted)]">Importuj financeos-run.json nebo ai-training-smoke.json. Pouze lokální prohlížeč, bez načítání vah, inference, uploadu či změny modelu. Deklarované hashe neověřují skutečné soubory. Smoke test používá náhodný miniaturní model, nikoli finančního asistenta.</p>
   <label className="block">Reporty trénování<input aria-label="Import výsledků trénování" type="file" multiple accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value="";if(files.length)void load(files);}}/></label>
   {runs.length?<><label>Vybraný běh<select aria-label="Výsledek trénování" className="finance-field mt-1 w-full" value={selected} onChange={e=>setSelected(Number(e.target.value))}>{runs.map((r,i)=><option key={i} value={i}>{i+1}. {r.kind==="smoke"?"CPU smoke":r.baseModelType+" / "+r.options.method+" / "+r.adapterSha256.slice(0,12)}</option>)}</select></label>
   {run?<div data-ai-training-result className="space-y-2">
     <p className="font-semibold">{run.kind==="smoke"?"Mechanický smoke test – ne nasaditelný model":"Deklarovaný fine-tuning – bez ověření adaptéru"}</p>
     {run.kind==="reviewed"?<><p>{run.datasetSchema} · {run.datasetHash===datasetHash?"Aktuální hash datasetu":"Jiný hash datasetu"}</p><p>{run.options.method} · {run.options.device} · {run.options.dtype} · rank {run.options.rank} · LR {run.options.learningRate} · seed {run.options.seed} · kontext {run.contextLimit}</p><p className="break-all">Deklarovaný hash adaptéru: {run.adapterSha256}</p></>:<p>Změněné tenzory adaptéru: {run.changedAdapterTensors} · max. rozdíl logitů: {fmt(run.maxLogitDifference)}</p>}
     <p>{run.trainCount} train / {run.validationCount} validation · trénovatelné parametry {run.trainableParameters.toLocaleString("cs-CZ")} / {run.totalParameters.toLocaleString("cs-CZ")} ({fmt(trainingLossSummary(run).trainablePct)} %)</p>
     <p>Validační loss: {fmt(run.validationLossBefore)} → {fmt(trainingLossSummary(run).final)} · změna {fmt(trainingLossSummary(run).change)} · nejlepší hodnota {fmt(trainingLossSummary(run).best)} (epocha {trainingLossSummary(run).bestEpoch})</p>
     <p>Modrá: validace · oranžová přerušovaná: trénink. Osa loss je automaticky škálovaná pro tento běh.</p><LossGraph run={run}/>
     <table className="w-full text-left"><thead><tr><th>Epocha</th><th>Train loss</th><th>Validation loss</th></tr></thead><tbody><tr><td>0</td><td>—</td><td>{fmt(run.validationLossBefore)}</td></tr>{run.epochs.map(e=><tr key={e.epoch}><td>{e.epoch}</td><td>{fmt(e.trainLoss)}</td><td>{fmt(e.validationLoss)}</td></tr>)}</tbody></table>
     <p>PyTorch {run.versions.torch} · Transformers {run.versions.transformers} · PEFT {run.versions.peft}</p>
   </div>:null}
   <div className="overflow-x-auto"><table className="w-full text-left"><caption className="font-semibold text-left">Přehled importovaných běhů</caption><thead><tr><th>Běh</th><th>Počáteční / konečná val. loss</th><th>Podmínky vůči vybranému</th></tr></thead><tbody>{runs.map((r,i)=><tr key={i} className="border-t border-[var(--border)]"><td>{i+1}. {r.kind==="smoke"?"Smoke":r.options.method+" r"+r.options.rank}</td><td>{fmt(r.validationLossBefore)} / {fmt(trainingLossSummary(r).final)}</td><td>{i===selected?"Vybrán":run&&comparableTrainingLoss(run,r)?"Shodné deklarované podmínky":"Neporovnávat přímo"}</td></tr>)}</tbody></table></div>
   <p className="text-[var(--muted)]">Shodné deklarované podmínky nejsou důkaz reprodukovatelnosti. Loss není finanční přesnost, nezávislá generalizace ani důvod k nasazení. Studio nevybírá vítěze. Výsledky jsou pouze v paměti.</p>
   <button type="button" className="finance-action" disabled={busy} onClick={()=>{setRuns([]);setSelected(0);setMessage("");}}>Vymazat výsledky trénování</button></>:null}
   {message?<p role="status">{message}</p>:null}
 </section>;
}
