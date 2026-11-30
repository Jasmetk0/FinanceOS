"use client";

import {useState,useSyncExternalStore} from "react";
import {readDcaPhases,serverDcaPhases,subscribeDcaPhases,saveDcaPhases} from "@/lib/shared/dca-calendar";
import {readPositionLimits,serverPositionLimits,subscribePositionLimits,savePositionLimits} from "@/lib/shared/direct-position-risk";
import {readBudgets,serverBudgets,subscribeBudgets,saveBudgets} from "@/lib/shared/position-budgets";
import {validateInvestmentPlanSnapshot,type SavedInvestmentPlan,type InvestmentPlanSnapshot} from "@/lib/shared/investment-plan-snapshot";

function snapshot(dca:string,weights:string,budgets:string){
  return validateInvestmentPlanSnapshot({version:1,dca:JSON.parse(dca),weights:JSON.parse(weights),budgets:JSON.parse(budgets)});
}
function count(value:InvestmentPlanSnapshot|null){
  return value?value.dca.length+" fází DCA · "+value.weights.length+" vah · "+value.budgets.length+" korunových stropů":"Žádná uložená záloha";
}
export function InvestmentPlanBackup(){
  const dca=useSyncExternalStore(subscribeDcaPhases,readDcaPhases,serverDcaPhases);
  const weights=useSyncExternalStore(subscribePositionLimits,readPositionLimits,serverPositionLimits);
  const budgets=useSyncExternalStore(subscribeBudgets,readBudgets,serverBudgets);
  const [remote,setRemote]=useState<SavedInvestmentPlan|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  let local:InvestmentPlanSnapshot|null=null;
  try{local=snapshot(dca,weights,budgets);}catch{/* Invalid storage must not become an empty backup. */}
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
    if(!remote||!local||busy)return;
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
  function restore(){
    if(!remote?.snapshot||busy)return;
    if(!window.confirm("Nahradit všechny současné DCA fáze a investiční limity touto databázovou kopií?"))return;
    try{
      const value=validateInvestmentPlanSnapshot(remote.snapshot);
      saveDcaPhases(value.dca);savePositionLimits(value.weights);saveBudgets(value.budgets);
      setMessage("Kopie načtena do aktuální relace. Pokud prohlížeč blokuje zápis, změny nemusí přežít jeho zavření.");
    }catch{setMessage("Kopii nelze načíst.");}
  }
  return <div className="space-y-3" data-investment-plan-backup>
    <p className="text-xs leading-5 text-[var(--muted)]">Ruční kopie tří typů plánů do SQLite, zahrnutá do běžného JSON exportu FinanceOS. Nejde o automatickou synchronizaci. Změny v prohlížeči znovu ulož, aby byly v další záloze.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Aktuální prohlížeč</p><p className="mt-1 text-sm font-semibold">{local?count(local):"Neplatná lokální data"}</p></div>
      <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Databázová kopie</p><p className="mt-1 text-sm font-semibold">{remote?count(remote.snapshot):"Nejprve načti stav"}</p>{remote?.updatedAt?<p className="mt-1 text-xs text-[var(--muted)]">{remote.updatedAt}</p>:null}</div>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="finance-action" disabled={busy} onClick={()=>void load()}>Načíst stav zálohy</button>
      <button type="button" className="finance-action finance-action-primary" disabled={busy||!remote||!local} onClick={()=>void save()}>Uložit kopii do databáze</button>
      <button type="button" className="finance-action" disabled={busy||!remote?.snapshot} onClick={restore}>Obnovit plány z databáze</button>
    </div>
    <p role="status" aria-live="polite" className="text-xs text-[var(--muted)]">{message}</p>
  </div>;
}
