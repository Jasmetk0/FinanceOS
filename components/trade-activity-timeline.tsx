"use client";
import {ScrollableAnalysisTable} from "./scrollable-analysis-table";
import type {parseTradeActivity} from "@/lib/shared/trade-activity";
type Report=ReturnType<typeof parseTradeActivity>;
const fmt=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
export function TradeActivityTimeline({report}:{report:Report}){
 const max=Math.max(1,...report.timeline.flatMap(m=>[m.buy.knownCzk??0,m.sell.knownCzk??0]));
 return <section aria-label="Měsíční investiční aktivita" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h4 className="text-sm font-semibold">Pravidelnost evidovaných nákupů</h4>
  <div className="grid gap-2 sm:grid-cols-2">{([["Předchozí období",report.regularity.previous],["Poslední období",report.regularity.recent]] as const).map(([label,r])=><div key={label} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="text-xl font-semibold">{r.buyMonths}/{r.months} měsíců s nákupem</p><p className="text-xs">Nejdelší série: {r.longestObservedBuyStreak} měsíců</p><p className="text-xs">Všechny evidované nákupy oceněny v {r.fullyPricedBuyMonths} měsících.</p></div>)}</div>
  <p className="text-xs text-[var(--muted)]">Měsíční objem známých nákupů a prodejů v Kč. Společná stupnice; délky pruhů nezahrnují neoceněné záznamy.</p>
  <div className="flex flex-wrap gap-3 text-xs"><span><span aria-hidden="true" className="text-emerald-500">● </span>Nákupy</span><span><span aria-hidden="true" className="text-amber-500">● </span>Prodeje</span></div>
  <ScrollableAnalysisTable label="Tabulka měsíčních nákupů a prodejů"><table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Měsíc</th><th>Nákupy</th><th>Prodeje</th></tr></thead><tbody>{report.timeline.map(m=><tr key={m.month} data-trade-month={m.month}><th scope="row">{m.month}</th>{(["buy","sell"] as const).map(kind=>{
   const v=m[kind],state=v.count===0?"no-records":v.knownCount===0?"unpriced":v.unknownCount?"partial":"priced";
   return <td key={kind} data-trade-kind={kind} data-trade-state={state}><div className="space-y-1"><p className="text-xs font-medium">{v.count===0?"Bez záznamů":v.knownCzk===null?"Nedoložená částka":fmt(v.knownCzk)}</p>{v.knownCzk!==null?<div aria-hidden="true" className="h-2 w-full rounded bg-[var(--border)]"><div className={"h-full rounded "+(kind==="buy"?"bg-emerald-500":"bg-amber-500")} style={{width:(v.knownCzk/max*100)+"%"}}/></div>:null}<p className="text-xs text-[var(--muted)]">{v.count} záznamů{v.unknownCount?" · "+v.unknownCount+" bez použitelné částky":""}</p></div></td>;
  })}</tr>)}</tbody></table></ScrollableAnalysisTable>
  <p className="text-xs leading-5 text-[var(--muted)]">Pravidelnost vyjadřuje pouze přítomnost evidovaných nákupů v měsících. Neprokazuje plnění DCA plánu, počet obchodních dnů ani úplnost historie. Měsíc bez záznamů není potvrzením nulových obchodů.</p>
 </section>;
}
