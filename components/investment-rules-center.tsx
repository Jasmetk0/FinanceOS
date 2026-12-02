"use client";
import {useMemo,useState,useSyncExternalStore} from "react";
import Link from "next/link";
import {readDcaPhases,serverDcaPhases,subscribeDcaPhases} from "@/lib/shared/dca-calendar";
import {readPositionLimits,serverPositionLimits,subscribePositionLimits,type RiskHolding} from "@/lib/shared/direct-position-risk";
import {readBudgets,serverBudgets,subscribeBudgets,type BudgetData} from "@/lib/shared/position-budgets";
import {readLookthroughLimits,serverLookthroughLimits,subscribeLookthroughLimits} from "@/lib/xray/lookthrough-limits";
import {readLocationLimits,serverLocationLimits,subscribeLocationLimits} from "@/lib/xray/location-limits";
import {readSectorLimits,serverSectorLimits,subscribeSectorLimits} from "@/lib/xray/sector-limits";
import {validateInvestmentPlanSnapshot} from "@/lib/shared/investment-plan-snapshot";
import {buildInvestmentRules,filterInvestmentRules,RULE_GROUPS,type RuleGroup,type RuleStatus} from "@/lib/shared/investment-rules-center";

const labels:Record<RuleGroup,string>={dca:"DCA fáze",weights:"Přímé váhy",budgets:"Korunové stropy",lookthrough:"X-Ray akcie",sectors:"Sektory",locations:"Geografie"};
const statuses:Record<RuleStatus,string>={breach:"Nad limitem v evidenci",recorded:"V limitu dle evidence",unknown:"Nedostupná hodnota",scheduled:"Budoucí fáze",active:"Platná fáze",paused:"Pozastaveno",superseded:"Historická fáze","open-xray":"Vyhodnotit v X-Ray"};
const money=(n:number,unit:"pct"|"czk")=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+(unit==="pct"?" %":" Kč");
export function InvestmentRulesCenter({holdings,budgets,staleAccounts,asOf}:{holdings:RiskHolding[];budgets:BudgetData;staleAccounts:number;asOf:string}){
 const dca=useSyncExternalStore(subscribeDcaPhases,readDcaPhases,serverDcaPhases);
 const weights=useSyncExternalStore(subscribePositionLimits,readPositionLimits,serverPositionLimits);
 const rawBudgets=useSyncExternalStore(subscribeBudgets,readBudgets,serverBudgets);
 const lookthrough=useSyncExternalStore(subscribeLookthroughLimits,readLookthroughLimits,serverLookthroughLimits);
 const sectors=useSyncExternalStore(subscribeSectorLimits,readSectorLimits,serverSectorLimits);
 const locations=useSyncExternalStore(subscribeLocationLimits,readLocationLimits,serverLocationLimits);
 const data=useMemo(()=>{
   try{
     const snapshot=validateInvestmentPlanSnapshot({version:1,dca:JSON.parse(dca),weights:JSON.parse(weights),budgets:JSON.parse(rawBudgets),lookthrough:JSON.parse(lookthrough),sectors:JSON.parse(sectors),locations:JSON.parse(locations)});
     return {result:buildInvestmentRules(snapshot,holdings,budgets,asOf),error:""};
   }catch(error){return {result:null,error:error instanceof Error?error.message:String(error)};}
 },[dca,weights,rawBudgets,lookthrough,sectors,locations,holdings,budgets,asOf]);
 const [group,setGroup]=useState<RuleGroup|"all">("all");
 const [query,setQuery]=useState("");
 const [attention,setAttention]=useState(false);
 const [masked,setMasked]=useState(false);
 const [visible,setVisible]=useState(30);
 const filtered=useMemo(()=>filterInvestmentRules(data.result?.rows??[],group,query,attention&&!masked),[data.result,group,query,attention,masked]);
 if(!data.result)return <p role="alert" className="text-sm text-[var(--warning)]">Pravidla nelze bezpečně načíst: {data.error}</p>;
 const result=data.result;
 const displayed=masked?[...filtered].sort((a,b)=>a.label.localeCompare(b.label)||a.id.localeCompare(b.id)):filtered;
 return <div data-investment-rules-center className="space-y-3">
   <p className="text-xs leading-5 text-[var(--muted)]">Přehled pravidel z aktuálního prohlížeče. Přímé váhy a korunové stropy se vyhodnocují nad poslední evidencí, DCA podle kalendářního data {asOf}. X-Ray pravidla vyžadují podklady načítané v jejich vlastním modulu; zde se neoznačují jako splněná.</p>
   <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
     {([["Všechna pravidla a fáze",result.rows.length],["Nad limitem v evidenci",result.breaches],["Nedostupná hodnota",result.unknown],["Vyžaduje X-Ray",result.requiresXray]] as const).map(([label,count])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{masked?"••••":count}</p></div>)}
   </div>
   {staleAccounts>0||budgets.unassignedBuyCount>0?<p className="rounded-lg border border-[var(--warning)]/25 p-3 text-xs leading-5 text-[var(--warning)]">Evidence může být neúplná: {staleAccounts} účtů se zastaralým nebo neznámým oceněním, {budgets.unassignedBuyCount} nákupů bez přiřazeného instrumentu. Stav v limitu není zárukou aktuálního rizika.</p>:null}
   <div className="flex flex-wrap gap-1" role="group" aria-label="Typ investičních pravidel">
     {(["all",...RULE_GROUPS] as const).map(key=><button key={key} type="button" className={"finance-action "+(group===key?"finance-action-primary":"")} aria-pressed={group===key} onClick={()=>{setGroup(key);setVisible(30);}}>{key==="all"?"Vše":labels[key]} {!masked?"("+String(key==="all"?result.rows.length:result.counts[key])+")":""}</button>)}
   </div>
   <div className="flex flex-wrap items-center gap-2">
     <input aria-label="Hledat investiční pravidla" value={query} onChange={e=>{setQuery(e.target.value);setVisible(30);}} placeholder="Název, ticker, ISIN..." className="finance-field h-9 min-w-0 flex-1"/>
     <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={attention&&!masked} disabled={masked} onChange={e=>{setAttention(e.target.checked);setVisible(30);}}/>Jen k ověření / nad limitem</label>
     <button type="button" className="finance-action" aria-pressed={masked} onClick={()=>{setMasked(v=>!v);setAttention(false);}}>{masked?"Zobrazit pravidla":"Skrýt hodnoty pravidel"}</button>
   </div>
   {displayed.length?<div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
     <table className="finance-data-table w-full min-w-[690px] text-left"><thead><tr><th>Pravidlo</th><th>Typ</th><th className="text-right">Limit / plán</th><th className="text-right">Evidence</th><th>Stav</th><th>Detail</th></tr></thead>
       <tbody>{displayed.slice(0,visible).map(row=><tr key={row.id}><td><p className="font-medium">{row.label}</p><p className="text-[10px] text-[var(--muted)]">{row.detail}</p></td><td>{labels[row.group]}</td><td className="text-right tabular-nums">{masked?"••••":money(row.limit,row.unit)}</td><td className="text-right tabular-nums">{masked?"••••":row.value===null?"—":money(row.value,row.unit)}</td><td className={!masked&&(row.status==="breach"||row.status==="unknown")?"text-[var(--warning)]":"text-[var(--muted)]"}>{masked?"••••":statuses[row.status]}</td><td><Link href={row.href} prefetch={false} className="text-xs font-medium text-[var(--accent)]">Otevřít ↗</Link></td></tr>)}</tbody>
     </table>
   </div>:<p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted)]">Žádná odpovídající pravidla.</p>}
   {displayed.length>visible?<button type="button" className="finance-action" onClick={()=>setVisible(n=>n+30)}>Zobrazit dalších 30</button>:null}
   <p className="text-xs text-[var(--muted)]">Úpravy prováděj v původních modulech. <Link href="/settings" prefetch={false} className="text-[var(--accent)]">Záloha a automatické ukládání ↗</Link></p>
 </div>;
}
