"use client";
import {ScrollableAnalysisTable} from "./scrollable-analysis-table";
import {useState} from "react";
import {TradeActivityTimeline} from "./trade-activity-timeline";
import {LOCAL_ANALYSIS_PERIODS,type LocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
import {parseTradeActivity} from "@/lib/shared/trade-activity";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
export function TradeActivity(){
 const [period,setPeriod]=useState<LocalAnalysisPeriod>(3);
 const [report,setReport]=useState<ReturnType<typeof parseTradeActivity>|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function run(){
   if(busy)return;
   setBusy(true);setError("");setReport(null);
   try{
     const r=await fetch("/api/analyst/trade-activity?months="+period,{cache:"no-store"});
     if(!r.ok)throw Error("Unavailable");
     setReport(parseTradeActivity(await r.json(),period));
   }catch{setError("Investiční aktivitu se nepodařilo sestavit.");}
   finally{setBusy(false);}
 }
 return <section aria-label="Investiční aktivita" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="text-sm font-semibold">Investiční aktivita</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Evidované nákupy a prodeje na investičních účtech ve dvou sousedících kalendářních obdobích UTC. Nezahrnuje aktuální měsíc, vklady, výběry ani převody.</p>
  <label className="block text-xs">Délka období investiční aktivity<select value={period} disabled={busy} onChange={e=>{setPeriod(Number(e.target.value) as LocalAnalysisPeriod);setReport(null);setError("");}} className="finance-field mt-1 h-10 w-full">{LOCAL_ANALYSIS_PERIODS.map(n=><option key={n} value={n}>{n} měsíců</option>)}</select></label>
  <button type="button" className="finance-action" disabled={busy} onClick={()=>void run()}>{busy?"Vyhodnocuji…":"Porovnat investiční aktivitu"}</button>
  {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
  {report?<ScrollableAnalysisTable label="Tabulka porovnání investiční aktivity"><table className="finance-data-table w-full min-w-[610px] text-left"><thead><tr><th>Období</th><th>Typ</th><th>Evidované záznamy</th><th>Známá částka v Kč</th><th>Bez použitelné částky</th></tr></thead><tbody>
  {([["Předchozí",report.scope.from,report.scope.previousTo,report.previous],["Poslední",report.scope.split,report.scope.recentTo,report.recent]] as const).flatMap(([label,from,to,w])=>(["buy","sell"] as const).map(kind=><tr key={label+kind}><td>{label} · {from} – {to}</td><th scope="row">{kind==="buy"?"Nákupy":"Prodeje"}</th><td>{w[kind].count}</td><td>{w[kind].knownCount?money(w[kind].knownCzk):"Nedoloženo"}</td><td>{w[kind].unknownCount}</td></tr>))}
  </tbody></table></ScrollableAnalysisTable>:null}
  {report?<TradeActivityTimeline report={report}/>:null}
  <p className="text-xs leading-5 text-[var(--muted)]">Počty představují záznamy v evidenci, ne ověřený počet obchodních pokynů. Částka je součet pouze známých hodnot se správným znaménkem. Nulový počet záznamů neprokazuje, že neproběhly obchody. Nejde o výnos, nákladovou bázi ani čisté vklady. Údaje se neukládají ani neposílají modelu.</p>
 </section>;
}
