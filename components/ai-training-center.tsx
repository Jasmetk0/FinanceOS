"use client";
import {useState,useRef} from "react";
import {createTrainingPlan,defaultTrainingOptions,inspectPlanPreflight,type TrainingOptions} from "@/lib/shared/ai-training-plan";
type Diagnostics=ReturnType<typeof inspectPlanPreflight>;
const gib=(n:number)=> (n/1024**3).toLocaleString("cs-CZ",{maximumFractionDigits:2})+" GiB";
export function AiTrainingCenter({datasetHash,train,validation,reviewReady}:{datasetHash:string;train:number;validation:number;reviewReady:boolean}){
 const [options,setOptions]=useState<TrainingOptions>(defaultTrainingOptions),[diagnostics,setDiagnostics]=useState<Diagnostics|null>(null),[message,setMessage]=useState("");
 const generation=useRef(0);
 let plan:ReturnType<typeof createTrainingPlan>|null=null;
 try{plan=createTrainingPlan(datasetHash,options);}catch{/* invalid input */}
 function change(patch:Partial<TrainingOptions>){
   generation.current++;setOptions(old=>({...old,...patch}));setDiagnostics(null);setMessage("");
 }
 function save(){
   if(!plan)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(plan,null,2)+"\n"],{type:"application/json"}));
   try{const a=document.createElement("a");a.href=url;a.download="financeos-training-plan.json";a.click();}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 async function inspect(file:File){
   const version=++generation.current;setDiagnostics(null);setMessage("");
   if(!plan||file.size<1||file.size>512*1024){setMessage("Neplatný preflight soubor.");return;}
   try{
     const result=inspectPlanPreflight(JSON.parse(await file.text()),plan,{train,validation});
     if(version===generation.current){setDiagnostics(result);setMessage("Preflight načten; deklarované údaje nejsou nezávisle ověřené.");}
   }catch{if(version===generation.current)setMessage("Preflight neodpovídá aktuálnímu plánu, datasetu nebo očekávanému formátu.");}
 }
 return <section data-ai-training-center aria-label="AI Training Center" className="space-y-3 rounded-xl border border-[var(--border)] p-3 text-xs">
   <h4 className="text-sm font-semibold">AI Training Center</h4>
   <p className="text-[var(--muted)]">Konfigurace pro lokální Python pipeline. Cesty k modelu, schválenému hodnocení a novému výstupnímu adresáři zadávej pouze v terminálu. Žádné automatické spouštění, instalace nebo změny vah.</p>
   <p>{reviewReady?"Všechna rozhodnutí v otevřeném hodnocení jsou označena jako schválená; CLI je znovu ověří.":"Hodnocení není kompletní. Lze připravit plán, ale trénování je blokováno."}</p>
   <div className="grid gap-2 sm:grid-cols-3">
     <label>Zařízení<select aria-label="Zařízení trénování" className="finance-field mt-1 w-full" value={options.device} onChange={e=>change(e.target.value==="cpu"?{device:"cpu",method:"lora",dtype:"float32"}:{device:"cuda"})}><option value="cpu">CPU</option><option value="cuda">NVIDIA CUDA</option></select></label>
     <label>Metoda<select aria-label="Metoda trénování" className="finance-field mt-1 w-full" value={options.method} onChange={e=>change({method:e.target.value as TrainingOptions["method"]})}><option value="lora">LoRA</option><option value="qlora" disabled={options.device!=="cuda"}>QLoRA (experimentální)</option></select></label>
     <label>Přesnost<select aria-label="Přesnost trénování" className="finance-field mt-1 w-full" value={options.dtype} onChange={e=>change({dtype:e.target.value as TrainingOptions["dtype"]})}><option value="float32">FP32</option><option value="bfloat16" disabled={options.device!=="cuda"}>BF16</option></select></label>
     {([{key:"epochs",label:"Epochy",min:1,max:3,step:1},{key:"rank",label:"LoRA rank",min:1,max:32,step:1},{key:"learningRate",label:"Learning rate",min:0.000001,max:0.001,step:"any"},{key:"maxLength",label:"Maximální počet tokenů",min:256,max:8192,step:1},{key:"seed",label:"Seed",min:0,max:4294967295,step:1}] as const).map(field=><label key={field.key}>{field.label}<input aria-label={field.label} className="finance-field mt-1 w-full" type="number" min={field.min} max={field.max} step={field.step} value={Number.isFinite(options[field.key])?options[field.key]:""} onChange={e=>change({[field.key]:e.target.valueAsNumber})}/></label>)}
   </div>
   {!plan?<p>Parametry jsou mimo podporovaný rozsah.</p>:<p>Plánované kroky optimalizátoru: {train*options.epochs} (jeden příklad na krok). Nejde o odhad času ani využití paměti.</p>}
   <button type="button" className="finance-action" disabled={!plan} onClick={save}>Exportovat trénovací plán</button>
   <details><summary className="cursor-pointer font-semibold">Příkazy v místním terminálu</summary><p>V izolovaném Python prostředí s odpovídajícími závislostmi, ze složky FinanceOS, nahraď cesty skutečnými lokálními cestami. Předem exportuj hodnocení výše. Výstup preflight ulož mimo repozitář.</p><code className="block break-all">python training/finetune.py preflight-plan --plan-file financeos-training-plan.json --model BASE_MODEL --review REVIEW_JSON &gt; preflight.json</code><p className="mt-2">Až po úplném schválení, vlastní kontrole preflight a ověření dostupné paměti:</p><code className="block break-all">python training/finetune.py train-plan --plan-file financeos-training-plan.json --model BASE_MODEL --review REVIEW_JSON --output NEW_ADAPTER_DIR --train-confirmed</code><p>QLoRA na GPU dosud nebylo prakticky ověřeno. Trénování znovu validuje dataset a model, ale tento import preflight není povinná autorizační kontrola.</p></details>
   <label className="block">Načíst preflight plánu<input aria-label="Načíst preflight plánu" className="finance-field mt-1 w-full" type="file" accept=".json,application/json" disabled={!plan} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void inspect(file);}}/></label>
   {diagnostics?<div data-ai-training-preflight className="space-y-1"><p>Typ modelu: {diagnostics.modelType} · limit kontextu {diagnostics.contextLimit} tokenů</p><p>Váhy na disku: {gib(diagnostics.baseWeightFileBytes)}</p><p>Deklarovaná volná GPU paměť: {diagnostics.freeBytes===null?"Není měřena":gib(diagnostics.freeBytes)+" / "+gib(diagnostics.totalBytes!)}</p><p>Nejdelší příklady: train {diagnostics.train.maxTokens}, validation {diagnostics.validation.maxTokens} tokenů</p><p>Stav hodnocení při preflight: {diagnostics.readyByReview?"Označeno jako schválené":"Nedokončeno"}</p><p>Neprokazuje, že se trénink vejde do paměti ani že GPU jádra fungují. Report je importovaný, nikoliv autentizovaný.</p></div>:null}
   {message?<p role="status">{message}</p>:null}
 </section>;
}
