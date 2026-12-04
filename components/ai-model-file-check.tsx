"use client";
import {useRef,useState} from "react";
import {inspectModelFileCheck,MAX_FILE_CHECK_BYTES} from "@/lib/shared/ai-model-file-check";
export function AiModelFileCheck({trainingReport}:{trainingReport:unknown}){
 const [result,setResult]=useState<ReturnType<typeof inspectModelFileCheck>|null>(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const active=useRef(false);
 async function load(file:File){
   if(active.current)return;
   active.current=true;setBusy(true);setResult(null);setMessage("");
   try{
     if(!file.size||file.size>MAX_FILE_CHECK_BYTES)throw Error("Invalid file");
     setResult(inspectModelFileCheck(JSON.parse(await file.text()),trainingReport));setMessage("Report kontroly souborů odpovídá této generaci.");
   }catch{setMessage("Kontrola souborů neodpovídá trénovacímu reportu nebo je neplatná.");}
   finally{active.current=false;setBusy(false);}
 }
 return <div data-ai-model-file-check className="space-y-2 border-t border-[var(--border)] pt-2">
   <p className="font-semibold">Lokální kontrola SHA-256</p>
   <p>V terminálu ze složky FinanceOS, s důvěryhodnými lokálními adresáři, spusť:</p>
   <code className="block break-all">python training/verify_model_files.py --model BASE_MODEL --adapter ADAPTER_DIR &gt; file-check.json</code>
   <p>Kontrola čte soubory po částech, nenačítá model ani nemění váhy. Udržuj soubory během kontroly neměnné. Import neprokazuje původ modelu, bezpečnost formátu ani propojení s Ollama runtime.</p>
   <label className="block">Report kontroly souborů<input aria-label="Import kontroly souborů modelu" type="file" accept=".json,application/json" className="finance-field mt-1 w-full" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void load(file);}}/></label>
   {result?<div data-ai-file-check-result><p>Importovaná kontrola: {result.baseFileCount} základních souborů a váhy adaptéru se shodují s reportem.</p><p>{result.configMatch==="matched"?"Konfigurace adaptéru: shodný deklarovaný hash.":"Starší report: konfigurace nemá původní hash; nelze ověřit její shodu."}</p><p>Neautentizovaný report, nikoliv povolení k nasazení.</p></div>:null}
   {message?<p role="status">{message}</p>:null}
 </div>;
}
