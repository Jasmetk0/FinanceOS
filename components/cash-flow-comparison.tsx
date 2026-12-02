"use client";
import {useState,useSyncExternalStore} from "react";
import {CashFlowAlertHistory} from "./cash-flow-alert-history";
import {readCashFlowAlertSettings,serverCashFlowAlertSettings,subscribeCashFlowAlertSettings,parseCashFlowAlertSettings,saveCashFlowAlertSettings,recoverCashFlowAlertSettings} from "@/lib/shared/cash-flow-alert-settings";
import {LOCAL_ANALYSIS_PERIODS,type LocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
import {parseCashFlowComparison} from "@/lib/shared/cash-flow-comparison";
import {evaluateCashFlowAlerts,parseCashFlowAlertThresholds,DEFAULT_CASH_FLOW_ALERT_THRESHOLDS} from "@/lib/shared/cash-flow-alerts";
const fmt=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
const pct=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const pp=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:2,signDisplay:"exceptZero"})+" p. b.";
export function CashFlowComparison(){
 const [period,setPeriod]=useState<LocalAnalysisPeriod>(3);
 const [report,setReport]=useState<ReturnType<typeof parseCashFlowComparison>|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const stored=useSyncExternalStore(subscribeCashFlowAlertSettings,readCashFlowAlertSettings,serverCashFlowAlertSettings);
 const savedSettings=parseCashFlowAlertSettings(stored);
 const [draft,setDraft]=useState<{base:string;savingsDrop:string;incomeDrop:string}|null>(null);
 const [settingsMessage,setSettingsMessage]=useState("");
 const values=draft??{base:stored,savingsDrop:String(savedSettings?.savingsDropPp??DEFAULT_CASH_FLOW_ALERT_THRESHOLDS.savingsDropPp),incomeDrop:String(savedSettings?.incomeDropPct??DEFAULT_CASH_FLOW_ALERT_THRESHOLDS.incomeDropPct)};
 const {savingsDrop,incomeDrop}=values;
 const conflict=draft!==null&&draft.base!==stored;
 const thresholds=savedSettings&&!conflict?parseCashFlowAlertThresholds({savingsDropPp:Number(savingsDrop.replace(",",".")),incomeDropPct:Number(incomeDrop.replace(",","."))}):null;
 function edit(field:"savingsDrop"|"incomeDrop",value:string){
   setDraft({...values,[field]:value});setSettingsMessage("");
 }
 function saveSettings(){
   if(!thresholds||!draft||conflict)return;
   try{saveCashFlowAlertSettings(draft.base,thresholds);setDraft(null);setSettingsMessage("Hranice uloženy v tomto prohlížeči.");}
   catch(e){setSettingsMessage(e instanceof Error?e.message:"Nastavení se nepodařilo uložit.");}
 }
 async function run(){
   if(busy)return;
   setBusy(true);setError("");setReport(null);
   try{
     const r=await fetch("/api/analyst/cash-flow-comparison?months="+period,{cache:"no-store"});
     if(!r.ok)throw Error("Unavailable");
     setReport(parseCashFlowComparison(await r.json(),period));
   }catch{setError("Porovnání cash flow se nepodařilo sestavit.");}
   finally{setBusy(false);}
 }
 return <section aria-label="Porovnání období cash flow" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="text-sm font-semibold">Porovnání období cash flow</h3>
   <p className="text-xs leading-5 text-[var(--muted)]">Dvě stejně dlouhá sousedící kalendářní období v UTC. Aktuální měsíc je vyloučen. Chybějící měsíční souhrn není nulový příjem ani výdaj.</p>
   <label className="block text-xs">Délka každého období<select value={period} disabled={busy} onChange={e=>{setPeriod(Number(e.target.value) as LocalAnalysisPeriod);setReport(null);setError("");}} className="finance-field mt-1 h-10 w-full">{LOCAL_ANALYSIS_PERIODS.map(n=><option key={n} value={n}>{n} měsíců</option>)}</select></label>
   <button type="button" className="finance-action" disabled={busy} onClick={()=>void run()}>{busy?"Porovnávám…":"Porovnat období"}</button>
   {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
   {report?<><div className="grid gap-2 sm:grid-cols-2">{([["Předchozí období",report.previous],["Poslední období",report.recent]] as const).map(([label,w])=><div key={label} className="rounded-xl border border-[var(--border)] p-3 space-y-1"><p className="text-sm font-semibold">{label}</p><p className="text-xs">{w.from} – {w.to}</p><p className="text-xs">Evidované měsíce: {w.observedMonths}/{w.expectedMonths}</p>{w.missingMonths.length?<p className="text-xs text-[var(--warning)]">Chybí: {w.missingMonths.join(", ")}</p>:null}<p className="text-xs">Evidované příjmy: {fmt(w.grossCzk)}</p><p className="text-xs">Čistý tok: {fmt(w.netCzk)}</p><p className="text-xs">Míra úspor: {pct(w.savingsRatePct)}</p></div>)}</div>
   <div aria-label="Rozdíl mezi obdobími" className="grid gap-2 sm:grid-cols-3">{([["Změna příjmů",fmt(report.delta.grossCzk)],["Změna čistého toku",fmt(report.delta.netCzk)],["Změna míry úspor",pp(report.delta.savingsRatePp)]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="text-lg font-semibold">{value}</p></div>)}</div></>:null}
   {report?<section aria-label="Upozornění z cash flow" className="space-y-2 rounded-xl border border-[var(--border)] p-3">
    <h4 className="text-sm font-semibold">Upozornění z cash flow</h4>
    <p className="text-xs text-[var(--muted)]">Pravidla vyhodnocená z tohoto porovnání, nikoliv průběžné sledování nebo investiční doporučení.</p>
    <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs">Pokles míry úspor (p. b.)<input type="text" inputMode="decimal" value={savingsDrop} disabled={!savedSettings||conflict} onChange={e=>edit("savingsDrop",e.target.value)} className="finance-field mt-1 h-10 w-full"/></label><label className="text-xs">Pokles příjmů (%)<input type="text" inputMode="decimal" value={incomeDrop} disabled={!savedSettings||conflict} onChange={e=>edit("incomeDrop",e.target.value)} className="finance-field mt-1 h-10 w-full"/></label></div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="finance-action" disabled={!savedSettings||conflict} onClick={()=>{setDraft({base:stored,savingsDrop:String(DEFAULT_CASH_FLOW_ALERT_THRESHOLDS.savingsDropPp),incomeDrop:String(DEFAULT_CASH_FLOW_ALERT_THRESHOLDS.incomeDropPct)});setSettingsMessage("");}}>Obnovit výchozí hranice</button>
      <button type="button" className="finance-action finance-action-primary" disabled={!draft||!thresholds||conflict} onClick={saveSettings}>Uložit hranice</button>
      {draft?<button type="button" className="finance-action" onClick={()=>{setDraft(null);setSettingsMessage("");}}>Načíst uložené hranice</button>:null}
    </div>
    <p className="text-xs text-[var(--muted)]">Hranice 0,01–100, nejvýše dvě desetinná místa. Přepočet je lokální. Ukládají se pouze výslovně potvrzené hranice, v tomto prohlížeči; nejsou součástí databázové zálohy.</p>
    {conflict?<p role="status" className="text-xs text-[var(--warning)]">Uložené hranice se změnily v jiné kartě. Načti uložené hranice; rozepsané hodnoty nebyly uloženy.</p>:!savedSettings?<div className="space-y-2"><p role="status" className="text-xs text-[var(--warning)]">Uložené nastavení je poškozené nebo nedostupné. Upozornění jsou skryta.</p><button type="button" className="finance-action" onClick={()=>{if(!window.confirm("Nahradit poškozené nastavení výchozími hranicemi?"))return;try{recoverCashFlowAlertSettings(stored);setDraft(null);setSettingsMessage("Výchozí hranice obnoveny.");}catch(e){setSettingsMessage(e instanceof Error?e.message:"Obnova se nezdařila.");}}}>Obnovit poškozené nastavení</button></div>:!thresholds?<p role="status" className="text-xs text-[var(--warning)]">Neplatné hranice upozornění. Oprav obě hodnoty; upozornění jsou do té doby skryta.</p>:null}
    {settingsMessage?<p role="status" className="text-xs">{settingsMessage}</p>:null}
    {thresholds?evaluateCashFlowAlerts(report,thresholds).map(a=><div key={a.id} data-cash-flow-alert={a.id} data-alert-status={a.status} className="rounded-lg border border-[var(--border)] p-2"><div className="flex flex-wrap justify-between gap-2"><p className="text-xs font-semibold">{a.title}</p><p className={"text-xs "+(a.status==="attention"?"text-[var(--warning)]":"text-[var(--muted)]")}>{a.status==="attention"?"Ke kontrole":a.status==="unavailable"?"Nedoloženo":"Bez upozornění"}</p></div><p className="mt-1 text-xs leading-5 text-[var(--muted)]">{a.detail}</p></div>):null}
   </section>:null}
   <CashFlowAlertHistory report={report} thresholds={thresholds}/>
   <p className="text-xs text-[var(--muted)]">Přítomnost souhrnu neprokazuje úplnost měsíčních dat. Výsledky nejsou součástí AI podkladu ani automaticky odesílány modelu.</p>
 </section>;
}
