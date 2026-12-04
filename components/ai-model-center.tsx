"use client";
import {useEffect,useRef,useState} from "react";
import {AiBenchmarkCenter} from "./ai-benchmark-center";
import {AiTrainingReviewStudio} from "./ai-training-review-studio";
import type {benchmarkManifest} from "@/lib/server/ai-benchmark-case";
import {parseModelInventory,type ModelInventory} from "@/lib/shared/ai-model-inventory";
export function AiModelCenter({enabled,configuredModel,financialModel,manifest}:{enabled:boolean;configuredModel:string|null;financialModel:string|null;manifest:ReturnType<typeof benchmarkManifest>}){
 const [inventory,setInventory]=useState<ModelInventory|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 async function refresh(){
   if(!enabled||active.current)return;
   const controller=new AbortController();active.current=controller;setBusy(true);setError("");setInventory(null);
   try{
     const response=await fetch("/api/analyst/models",{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const parsed=parseModelInventory(await response.json());
     if(!parsed)throw Error("Invalid");
     if(active.current===controller)setInventory(parsed);
   }catch{if(active.current===controller)setError("Seznam modelů nelze načíst. Ověř, že důvěryhodná lokální služba běží.");}
   finally{if(active.current===controller){active.current=null;setBusy(false);}}
 }
 return <div data-ai-model-center className="space-y-3">
   <p className="text-xs text-[var(--muted)]">Pouze ruční kontrola seznamu na 127.0.0.1:11434. Žádné finanční údaje, inference, instalace ani automatické přepínání modelu. Název nebo přítomnost v seznamu nedokazuje offline provoz.</p>
   <dl className="grid gap-3 sm:grid-cols-2 text-sm"><div><dt className="text-xs text-[var(--muted)]">Konfigurovaný model</dt><dd className="break-all font-semibold">{configuredModel??"Nenastaven"}</dd></div><div><dt className="text-xs text-[var(--muted)]">Model povolený pro finanční podklady</dt><dd className="break-all font-semibold">{financialModel??"Zakázán"}</dd></div></dl>
   <button type="button" className="finance-action" disabled={!enabled||busy} onClick={()=>void refresh()}>{busy?"Kontroluji…":"Načíst lokální modely"}</button>
   {!enabled?<p className="text-xs text-[var(--muted)]">Lokální kontrola je vypnutá nebo je aktivní Preview.</p>:null}
   {error?<p role="alert" className="text-sm text-[var(--warning)]">{error}</p>:null}
   {inventory?<div className="space-y-2" aria-live="polite">
     <p className="text-sm font-semibold">Nalezené podporované modely: {inventory.models.length}</p>
     {inventory.excludedCount?<p className="text-xs text-[var(--muted)]">Vynechané nepodporované názvy: {inventory.excludedCount}</p>:null}
     {configuredModel&&!inventory.models.some(m=>m.name===configuredModel)?<p className="text-xs text-[var(--warning)]">Přesný konfigurovaný název nebyl nalezen. To nevylučuje existenci jiného aliasu.</p>:null}
     {inventory.models.map(m=><div key={m.name} className="rounded-xl border border-[var(--border)] p-3 space-y-1">
       <p className="break-all text-sm font-semibold">{m.name}{m.name===configuredModel?" · konfigurovaný":""}</p>
       <p className="text-xs">{(m.sizeBytes/1e9).toLocaleString("cs-CZ",{maximumFractionDigits:2})} GB na disku (nikoli nárok na RAM)</p>
       <p className="break-all font-mono text-xs text-[var(--muted)]">{m.digest}</p>
     </div>)}
     {inventory.models.length?<AiBenchmarkCenter models={inventory.models} manifest={manifest}/>:null}
     {!inventory.models.length?<p className="text-xs text-[var(--muted)]">Žádný podporovaný model v seznamu.</p>:null}
   </div>:null}
   <AiTrainingReviewStudio/>
   <details className="text-xs"><summary className="cursor-pointer font-semibold">Syntetický benchmark – místní terminál</summary><p className="mt-2">Použij pouze již nainstalovaný důvěryhodný offline model. Vyber přesný název, spusť příkaz ve složce FinanceOS a ulož výstup odděleně od osobních dat.</p><code className="mt-2 block break-all">npm run --silent ai:eval -- &lt;model&gt; --synthetic-offline-confirmed</code><p className="mt-2">Změna produkční konfigurace zůstává ruční a vyžaduje restart. Terminál umožňuje i export kompletního reportu pro ruční hodnocení.</p></details>
 </div>;
}
