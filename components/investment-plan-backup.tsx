"use client";

import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {readSavingsGoals,serverSavingsGoals,subscribeSavingsGoals,restoreSavingsGoals} from "@/lib/shared/savings-goal-library";
import {readFireLibrary,serverFireLibrary,subscribeFireLibrary,restoreFireLibrary} from "@/lib/simulator/fire-scenario-library";
import {enablePlanAutosave,stopPlanAutosave,readPlanAutosave,serverPlanAutosave,subscribePlanAutosave} from "@/lib/shared/plan-autosave-session";
import {readDcaPhases,serverDcaPhases,subscribeDcaPhases,saveDcaPhases} from "@/lib/shared/dca-calendar";
import {readPositionLimits,serverPositionLimits,subscribePositionLimits,savePositionLimits} from "@/lib/shared/direct-position-risk";
import {readBudgets,serverBudgets,subscribeBudgets,saveBudgets} from "@/lib/shared/position-budgets";
import {readLookthroughLimits,serverLookthroughLimits,subscribeLookthroughLimits,restoreLookthroughLimits} from "@/lib/xray/lookthrough-limits";
import {readLocationLimits,serverLocationLimits,subscribeLocationLimits,restoreLocationLimits} from "@/lib/xray/location-limits";
import {readSectorLimits,serverSectorLimits,subscribeSectorLimits,restoreSectorLimits} from "@/lib/xray/sector-limits";
import {validateInvestmentPlanSnapshot,type SavedInvestmentPlan,type InvestmentPlanSnapshot} from "@/lib/shared/investment-plan-snapshot";

function snapshot(dca:string,weights:string,budgets:string,lookthrough:string,sectors:string,locations:string,fire:string,savingsGoals:string){
  return validateInvestmentPlanSnapshot({version:1,dca:JSON.parse(dca),weights:JSON.parse(weights),budgets:JSON.parse(budgets),lookthrough:JSON.parse(lookthrough),sectors:JSON.parse(sectors),locations:JSON.parse(locations),fire:JSON.parse(fire),savingsGoals:JSON.parse(savingsGoals)});
}
function requireManualRestore(){
  const status=readPlanAutosave().status;
  if(status==="ready"||status==="saving")throw Error("Před obnovením vypni automatické ukládání.");
}
function count(value:InvestmentPlanSnapshot|null){
  return value?value.dca.length+" fází DCA · "+value.weights.length+" vah · "+value.budgets.length+" korunových stropů · "+(value.lookthrough?.length??0)+" X-Ray limitů · "+(value.sectors?.length??0)+" sektorových limitů · "+(value.locations?.length??0)+" geografických limitů · "+(value.fire?.records.length??0)+" FIRE scénářů · "+(value.savingsGoals?.records.length??0)+" životních cílů":"Žádná uložená záloha";
}
export function InvestmentPlanBackup(){
  const dca=useSyncExternalStore(subscribeDcaPhases,readDcaPhases,serverDcaPhases);
  const weights=useSyncExternalStore(subscribePositionLimits,readPositionLimits,serverPositionLimits);
  const budgets=useSyncExternalStore(subscribeBudgets,readBudgets,serverBudgets);
  const lookthrough=useSyncExternalStore(subscribeLookthroughLimits,readLookthroughLimits,serverLookthroughLimits);
  const sectors=useSyncExternalStore(subscribeSectorLimits,readSectorLimits,serverSectorLimits);
  const locations=useSyncExternalStore(subscribeLocationLimits,readLocationLimits,serverLocationLimits);
  const fire=useSyncExternalStore(subscribeFireLibrary,readFireLibrary,serverFireLibrary);
  const savingsGoals=useSyncExternalStore(subscribeSavingsGoals,readSavingsGoals,serverSavingsGoals);
  const auto=useSyncExternalStore(subscribePlanAutosave,readPlanAutosave,serverPlanAutosave);
  const active=auto.status==="ready"||auto.status==="saving";
  const [remote,setRemote]=useState<SavedInvestmentPlan|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const restoreRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>{restoreRequest.current?.abort();},[]);
  let local:InvestmentPlanSnapshot|null=null;
  try{local=snapshot(dca,weights,budgets,lookthrough,sectors,locations,fire,savingsGoals);}catch{/* Invalid storage must not become an empty backup. */}
  async function load(){
    setBusy(true);setMessage("");
    try{
      const response=await fetch("/api/investment-plan-backup",{cache:"no-store"});
      const payload=await response.json();
      if(!response.ok)throw Error(payload.error||"Načtení selhalo.");
      setRemote(payload);setMessage("Stav zálohy načten.");
    }catch(error){setRemote(null);setMessage(error instanceof Error?error.message:String(error));}
    finally{setBusy(false);}
  }
  async function save(){
    if(!remote||!local||busy||active)return;
    if(!window.confirm("Uložit aktuální plány do databáze a nahradit předchozí kopii?"))return;
    setBusy(true);setMessage("");
    try{
      const response=await fetch("/api/investment-plan-backup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({expectedRevision:remote.revision,snapshot:local})});
      const payload=await response.json();
      if(!response.ok){if(response.status===409)setRemote(null);throw Error(payload.error||"Uložení selhalo.");}
      setRemote(payload);setMessage("Kopie uložena do databáze. Bude součástí dalších exportů a záloh.");
    }catch(error){setMessage(error instanceof Error?error.message:String(error));}
    finally{setBusy(false);}
  }
  async function restore(){
    if(!remote?.snapshot||busy||active||restoreRequest.current)return;
    const request=new AbortController();
    restoreRequest.current=request;
    setBusy(true);setMessage("");
    let writing=false;
    try{
      // A full JSON restore can change SQLite while router.refresh preserves this component's state.
      const response=await fetch("/api/investment-plan-backup",{cache:"no-store",signal:request.signal});
      const payload=await response.json();
      if(request.signal.aborted)return;
      requireManualRestore();
      if(!response.ok)throw Error(payload?.error||"Aktuální zálohu se nepodařilo načíst.");
      if(!payload||typeof payload!=="object"||(payload.snapshot===null
        ?payload.revision!==null||payload.updatedAt!==null
        :typeof payload.revision!=="string"||!/^[a-f0-9]{64}$/.test(payload.revision)||typeof payload.updatedAt!=="string"))
        throw Error("Aktuální revizi zálohy se nepodařilo ověřit.");
      const latest:SavedInvestmentPlan={revision:payload.revision,updatedAt:payload.updatedAt,snapshot:payload.snapshot===null?null:validateInvestmentPlanSnapshot(payload.snapshot)};
      if(!latest.snapshot){
        setRemote(latest);setMessage("Databázová záloha již není dostupná. Lokální plány zůstaly beze změny.");return;
      }
      if(latest.revision!==remote.revision){
        setRemote(latest);setMessage("Záloha v databázi se mezitím změnila. Zobrazena je aktuální kopie; zkontroluj ji a spusť obnovu znovu.");return;
      }
      if(!window.confirm("Nahradit všechny současné DCA fáze, investiční limity, FIRE scénáře a životní cíle touto databázovou kopií? Starší kopie bez těchto skupin je vymaže."))return;
      if(request.signal.aborted)return;
      requireManualRestore();
      const value=latest.snapshot;
      // The request and confirmation may outlive edits in another tab. Check every group before the first write.
      if(readDcaPhases()!==dca||readPositionLimits()!==weights||readBudgets()!==budgets||readFireLibrary()!==fire||readSavingsGoals()!==savingsGoals||readLookthroughLimits()!==lookthrough||readSectorLimits()!==sectors||readLocationLimits()!==locations)throw Error("Lokální plány se mezitím změnily.");
      // LocalStorage has no multi-key transaction; a later write can fail.
      writing=true;
      restoreSavingsGoals(savingsGoals,value.savingsGoals??{version:1,records:[]});
      restoreFireLibrary(fire,value.fire??{version:1,records:[]});
      saveDcaPhases(value.dca);savePositionLimits(value.weights);saveBudgets(value.budgets);restoreLookthroughLimits(lookthrough,value.lookthrough??[]);restoreSectorLimits(sectors,value.sectors??[]);restoreLocationLimits(locations,value.locations??[]);
      setMessage("Kopie načtena do aktuální relace. Pokud prohlížeč blokuje zápis, změny nemusí přežít jeho zavření.");
    }catch(error){if(!request.signal.aborted)setMessage((writing?"Obnovení se nezdařilo nebo bylo pouze částečné. Ověř jednotlivé skupiny: ":"Obnovení se nezdařilo; lokální plány zůstaly beze změny: ")+(error instanceof Error?error.message:String(error)));}
    finally{if(restoreRequest.current===request)restoreRequest.current=null;setBusy(false);}
  }
  return <div className="space-y-3" data-investment-plan-backup>
    <p className="text-xs leading-5 text-[var(--muted)]">Kopie všech šesti skupin investičních pravidel a knihoven FIRE scénářů a životních cílů do SQLite je součástí běžného JSON exportu FinanceOS. Ruční režim je výchozí. Automatické ukládání lze zapnout pro aktuální relaci po sjednocení obou kopií.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Aktuální prohlížeč</p><p className="mt-1 text-sm font-semibold">{local?count(local):"Neplatná lokální data"}</p></div>
      <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Databázová kopie</p><p className="mt-1 text-sm font-semibold">{remote?count(remote.snapshot):"Nejprve načti stav"}</p>{remote?.updatedAt?<p className="mt-1 text-xs text-[var(--muted)]">{remote.updatedAt}</p>:null}</div>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="finance-action" disabled={busy||active} onClick={()=>void load()}>Načíst stav zálohy</button>
      <button type="button" className="finance-action finance-action-primary" disabled={busy||active||!remote||!local} onClick={()=>void save()}>Uložit kopii do databáze</button>
      <button type="button" className="finance-action" disabled={busy||active||!remote?.snapshot} onClick={()=>void restore()}>Obnovit plány z databáze</button>
    </div>
    <div className="rounded-xl border border-[var(--border)] p-3" data-plan-autosave={auto.status}>
      <p className="text-sm font-semibold">Automatické ukládání v této relaci</p>
      <p role="status" className="mt-1 text-xs text-[var(--muted)]">{auto.message}</p>
      <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Po obnovení stránky se vypne. Při změně v jiné kartě nebo konfliktu databáze se pozastaví. Počkej na dokončení zápisu před zavřením okna.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="finance-action" disabled={busy||active||!remote?.snapshot||!local} onClick={()=>{
          if(remote&&enablePlanAutosave(remote)){setRemote(null);setMessage("");}
        }}>Zapnout automatické ukládání</button>
        <button type="button" className="finance-action" disabled={busy||auto.status==="saving"||auto.status==="off"} onClick={()=>{stopPlanAutosave();setRemote(null);}}>Vypnout automatické ukládání</button>
      </div>
    </div>
    <p role="status" aria-live="polite" className="text-xs text-[var(--muted)]">{message}</p>
  </div>;
}
