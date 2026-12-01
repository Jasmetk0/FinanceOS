"use client";
import {useState,useSyncExternalStore} from "react";
import {appendCashFlowHistory,clearCashFlowHistory,createCashFlowHistoryEntry,parseCashFlowHistory,readCashFlowHistory,serverCashFlowHistory,subscribeCashFlowHistory,CASH_FLOW_HISTORY_LIMIT} from "@/lib/shared/cash-flow-alert-history";
import type {CashFlowAlertThresholds} from "@/lib/shared/cash-flow-alerts";
import type {parseCashFlowComparison} from "@/lib/shared/cash-flow-comparison";
const names={"coverage":"Evidence","negative-net":"Čistý tok","savings-drop":"Míra úspor","income-drop":"Příjmy"} as const;
const labels={attention:"Ke kontrole",observed:"Bez upozornění",unavailable:"Nedoloženo"};
export function CashFlowAlertHistory({report,thresholds}:{report:ReturnType<typeof parseCashFlowComparison>|null;thresholds:CashFlowAlertThresholds|null}){
 const raw=useSyncExternalStore(subscribeCashFlowHistory,readCashFlowHistory,serverCashFlowHistory);
 const entries=parseCashFlowHistory(raw);
 const [message,setMessage]=useState("");
 const [expanded,setExpanded]=useState(false);
 function save(){
   if(!report||!thresholds||!entries)return;
   try{appendCashFlowHistory(raw,createCashFlowHistoryEntry(report,thresholds,new Date().toISOString()));setMessage("Snímek upozornění uložen.");}
   catch(e){setMessage(e instanceof Error?e.message:"Snímek nelze uložit.");}
 }
 function clear(){
   if(!window.confirm("Trvale odstranit všechny uložené snímky upozornění v tomto prohlížeči?"))return;
   try{clearCashFlowHistory(raw);setMessage("Historie odstraněna.");}
   catch(e){setMessage(e instanceof Error?e.message:"Historii nelze odstranit.");}
 }
 return <section aria-label="Historie upozornění cash flow" className="space-y-2 rounded-xl border border-[var(--border)] p-3">
  <h4 className="text-sm font-semibold">Historie upozornění</h4>
  <p className="text-xs leading-5 text-[var(--muted)]">Výslovně uložené snímky stavů, období, času uložení a hranic. Bez částek, textů z transakcí a automatického sledování. I samotné stavy mohou vypovídat o finanční situaci. Historie zůstává v tomto prohlížeči mimo databázovou zálohu.</p>
  <div className="flex flex-wrap gap-2"><button type="button" className="finance-action" disabled={!report||!thresholds||!entries||entries.length>=CASH_FLOW_HISTORY_LIMIT} onClick={save}>Uložit snímek upozornění</button><button type="button" className="finance-action" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?"Skrýt historii":"Zobrazit historii"}</button><button type="button" className="finance-action" disabled={entries?.length===0} onClick={clear}>Smazat historii upozornění</button></div>
  {message?<p role="status" className="text-xs">{message}</p>:null}
  {!entries?<p role="status" className="text-xs text-[var(--warning)]">Historie je poškozená nebo nedostupná. Nebyla automaticky přepsána.</p>:<p className="text-xs">Uloženo {entries.length}/{CASH_FLOW_HISTORY_LIMIT} snímků.</p>}
  {expanded&&entries?.length?<div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[790px] text-left"><thead><tr><th>Uloženo (UTC)</th><th>Porovnávané období</th><th>Hranice úspor / příjmů</th>{Object.values(names).map(n=><th key={n}>{n}</th>)}</tr></thead><tbody>{entries.map((e,i)=><tr key={e.savedAt+"-"+i}><td>{e.savedAt}</td><td>{e.previousFrom} – {e.recentTo} ({e.period}+{e.period})</td><td>{e.thresholds.savingsDropPp.toLocaleString("cs-CZ")} p. b. / {e.thresholds.incomeDropPct.toLocaleString("cs-CZ")} %</td>{(Object.keys(names) as (keyof typeof names)[]).map(id=><td key={id} className={e.statuses[id]==="attention"?"text-[var(--warning)]":""}>{labels[e.statuses[id]]}</td>)}</tr>)}</tbody></table></div>:null}
  <p className="text-xs text-[var(--muted)]">Novější snímek bez upozornění není důkazem vyřešení dřívějšího problému. Odlišná období nebo hranice nejsou přímo srovnatelné. Stejný snímek stavů pro stejné období a hranice se neukládá dvakrát.</p>
 </section>;
}
