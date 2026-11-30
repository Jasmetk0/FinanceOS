"use client";

import {useMemo,useState,useSyncExternalStore} from "react";
import Link from "next/link";
import {providerLabel} from "@/lib/provider-visuals";
import {evaluateBudgets,parseBudgets,readBudgets,serverBudgets,subscribeBudgets,saveBudgets,type BudgetData,type BudgetKind} from "@/lib/shared/position-budgets";

const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
const label=(kind:BudgetKind)=>kind==="purchases"?"Hrubé evidované nákupy":"Tržní hodnota";
export function PositionBudgets({data}:{data:BudgetData}){
 const raw=useSyncExternalStore(subscribeBudgets,readBudgets,serverBudgets);
 const limits=useMemo(()=>parseBudgets(raw),[raw]);
 const checks=useMemo(()=>evaluateBudgets(data,limits),[data,limits]);
 const [selected,setSelected]=useState("");
 const [kind,setKind]=useState<BudgetKind>("purchases");
 const [cap,setCap]=useState("");
 const [masked,setMasked]=useState(false);
 const amount=Number(cap.replace(",","."));
 const valid=data.positions.some(p=>p.assetId===selected)&&Number.isFinite(amount)&&amount>0&&amount<=1e12;
 function select(id:string,nextKind:BudgetKind){
   setSelected(id);setKind(nextKind);
   const existing=limits.find(l=>l.assetId===id&&l.kind===nextKind);
   setCap(existing?String(existing.capCzk):"");
 }
 return <div className="space-y-3" data-position-budgets>
   <p className="text-xs leading-5 text-[var(--muted)]">Nákupní rozpočet sčítá záporné evidované částky nákupů v Kč za celou dostupnou historii. Prodeje ho nesnižují. Nejde o pořizovací cenu otevřené pozice, čisté vklady ani garantovanou kompletní historii. Samostatně lze nastavit strop tržní hodnoty.</p>
   <p role="status" className="rounded-xl border border-[var(--warning)]/25 p-3 text-xs text-[var(--warning)]">Historie nemusí být úplná. Nákupy bez platné záporné částky v Kč se nesčítají; případné poplatky mimo částku transakce nejsou přičítány. {data.unassignedBuyCount} nákupů bez přiřazeného instrumentu nelze zahrnout. Tržní hodnoty jsou poslední evidované, nikoli nutně dnešní.</p>
   <div className="flex justify-end"><button type="button" aria-pressed={masked} onClick={()=>setMasked(v=>!v)} className="finance-action">{masked?"Zobrazit rozpočty":"Skrýt rozpočty"}</button></div>
   <form className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_130px_auto] xl:items-end" onSubmit={event=>{
     event.preventDefault();if(!valid)return;
     const asset=data.positions.find(p=>p.assetId===selected);if(!asset)return;
     saveBudgets([...limits.filter(l=>l.assetId!==selected||l.kind!==kind),{assetId:selected,label:asset.symbol+" · "+asset.name,kind,capCzk:amount}]);
     setSelected("");setCap("");
   }}>
     <label className="min-w-0 text-xs">Instrument
       <select value={selected} onChange={e=>select(e.target.value,kind)} className="finance-field mt-1 h-10 w-full">
         <option value="">Vyber instrument</option>
         {data.positions.map(p=><option key={p.assetId} value={p.assetId}>{p.symbol} · {p.name} · {providerLabel(p.provider)} · {p.assetId}</option>)}
       </select>
     </label>
     <label className="min-w-0 text-xs">Typ limitu
       <select value={kind} onChange={e=>select(selected,e.target.value as BudgetKind)} className="finance-field mt-1 h-10 w-full">
         <option value="purchases">Hrubé evidované nákupy</option><option value="market">Tržní hodnota</option>
       </select>
     </label>
     <label className="text-xs">Strop (Kč)<input value={cap} inputMode="decimal" onChange={e=>setCap(e.target.value)} placeholder="25000" className="finance-field mt-1 h-10 w-full"/></label>
     <button type="submit" disabled={!valid} className="finance-action finance-action-primary disabled:opacity-40">Uložit rozpočet</button>
   </form>
   {checks.length?<div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
     {checks.map(row=><div key={JSON.stringify([row.assetId,row.kind])} className="flex flex-wrap items-center justify-between gap-3 p-3">
       <div className="min-w-0 flex-1">
         {row.evidence?<Link prefetch={false} href={"/investments/"+encodeURIComponent(row.evidence.symbol)+"?asset="+encodeURIComponent(row.assetId)} className="break-words text-sm font-semibold hover:text-[var(--accent)]">{row.label} ↗</Link>:<p className="break-words text-sm font-semibold">{row.label}</p>}
         <p className="text-xs text-[var(--muted)]">{label(row.kind)}</p>
         <p className="mt-1 text-xs tabular-nums">{masked?"••••":money(row.value)+" / "+money(row.capCzk)}</p>
         {!masked&&row.kind==="purchases"&&row.evidence?<p className="text-xs text-[var(--muted)]">{row.evidence.buyCount} evidovaných nákupů · {row.evidence.unpricedBuyCount} bez použitelné částky v Kč</p>:null}
       </div>
       <div className="text-right text-xs">
         <p className={!masked&&row.status==="over"?"text-[var(--warning)]":"text-[var(--muted)]"}>{masked?"••••":row.status==="unknown"?"Nelze vyhodnotit":row.status==="over"?"Evidováno nad stropem":"Pod stropem dle evidence"}</p>
         {!masked&&row.remainingRecordedCzk!==null&&row.kind==="purchases"?<p className="mt-1 text-[var(--muted)]">Rozdíl dle evidence: {money(row.remainingRecordedCzk)}</p>:null}
       </div>
       <button type="button" aria-label={"Odstranit rozpočet: "+row.label+" "+label(row.kind)} onClick={()=>saveBudgets(limits.filter(l=>l.assetId!==row.assetId||l.kind!==row.kind))} className="finance-action">Odstranit</button>
     </div>)}
   </div>:<p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted)]">Zatím žádné korunové stropy.</p>}
   <p className="text-xs text-[var(--muted)]">Rozdíl dle evidence není doporučení ani potvrzený prostor k dokupu. Limity jsou pouze lokální a neprovádějí žádné obchody.</p>
 </div>;
}
