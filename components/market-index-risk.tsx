"use client";
import {useMemo,useState} from "react";
import type {MarketIndexRow} from "@/lib/server/market-index-history";
import {indexRiskMetrics} from "@/lib/shared/index-risk-metrics";
const pct=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const colors=["#48d8ac","#92aeff","#ffc276","#f08fb8"];
export function MarketIndexRisk({rows,ids,start,end}:{rows:MarketIndexRow[];ids:string[];start:string;end:string}){
 const [expanded,setExpanded]=useState(false);
 const report=useMemo(()=>rows.filter(r=>ids.includes(r.id)).map(row=>{
   try{return {row,metrics:indexRiskMetrics(row.points,start,end),error:""};}
   catch(error){return {row,metrics:null,error:error instanceof Error?error.message:String(error)};}
 }),[rows,ids,start,end]);
 const min=Math.min(-1,...report.map(r=>r.metrics?.maxDrawdownPct??0));
 const x=(date:string)=>24+912*(Date.parse(date)-Date.parse(start))/Math.max(1,Date.parse(end)-Date.parse(start));
 const y=(v:number)=>20+164*v/min;
 return <section className="finance-surface p-4 sm:p-5" data-index-risk aria-label="Historické riziko indexů">
   <h2 className="text-base font-semibold">Historické propady a riziko indexů</h2>
   <p className="mt-1 text-xs leading-5 text-[var(--muted)]">{start} až {end} · společné hraniční dny, každý index používá vlastní dostupné denní body uvnitř období. Výsledky jsou v původní měně indexu a podle jeho cenové či performance metodiky, nikoli výnos českého investora.</p>
   <div className="finance-scrollbar mt-3 overflow-x-auto rounded-xl border border-[var(--border)]"><table className="finance-data-table w-full min-w-[790px] text-left"><thead><tr><th>Index</th><th className="text-right">Výnos</th><th className="text-right">CAGR</th><th className="text-right">Max. propad</th><th className="text-right">Nyní pod vrcholem</th><th className="text-right">Volatilita*</th><th>Obnova vrcholu</th></tr></thead><tbody>
     {report.map(({row,metrics,error})=><tr key={row.id}><td><p className="font-medium">{row.name}</p><p className="text-[10px] text-[var(--muted)]">{row.currency} · {row.basis==="price"?"cenový":"performance"}</p>{metrics?.gaps?<p className="text-[10px] text-[var(--warning)]">{metrics.gaps} mezer delších než 7 dní</p>:null}{error?<p className="text-[10px] text-[var(--warning)]">{error}</p>:null}</td>
       <td className="text-right">{pct(metrics?.returnPct??null)}</td><td className="text-right">{pct(metrics?.cagr??null)}</td>
       <td className="text-right text-[var(--danger)]">{pct(metrics?.maxDrawdownPct??null)}{metrics?.troughDate?<p className="text-[10px] text-[var(--muted)]">{metrics.peakDate} → {metrics.troughDate}</p>:null}</td>
       <td className="text-right">{pct(metrics?.currentDrawdownPct??null)}</td><td className="text-right">{pct(metrics?.volatilityPct??null)}</td>
       <td>{!metrics?"—":!metrics.peakDate?"Bez zaznamenaného propadu":metrics.recoveredAt?metrics.recoveredAt+" · "+metrics.daysToRecovery+" dní":"Do konce období neobnoven"}</td></tr>)}
   </tbody></table></div>
   <button type="button" className="finance-action mt-3" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?"Skrýt graf propadů":"Zobrazit graf propadů"}</button>
   {expanded?<div className="mt-3 overflow-x-auto rounded-xl border border-[var(--border)]">
     <svg viewBox="0 0 960 216" className="block h-auto min-w-[550px] w-full" role="img" aria-label="Propady indexů od dosavadních vrcholů">
       {[0,.25,.5,.75,1].map(t=><g key={t}><line x1="24" x2="936" y1={20+t*164} y2={20+t*164} stroke="currentColor" opacity=".12"/><text x="28" y={16+t*164} fontSize="10" fill="currentColor">{pct(t*min)}</text></g>)}
       {report.map(({row,metrics},i)=>metrics?<path key={row.id} d={metrics.drawdowns.map((p,j)=>((j&&Date.parse(p.date)-Date.parse(metrics.drawdowns[j-1].date)<=7*86400000)?"L":"M")+x(p.date).toFixed(2)+" "+y(p.pct).toFixed(2)).join(" ")} fill="none" stroke={colors[i%colors.length]} strokeWidth="2"/>:null)}
       <text x="24" y="207" fontSize="11" fill="currentColor">{start}</text><text x="936" y="207" textAnchor="end" fontSize="11" fill="currentColor">{end}</text>
     </svg>
     <div className="flex flex-wrap gap-3 p-3 text-xs">{report.map(({row},i)=><span key={row.id} style={{color:colors[i%colors.length]}}>{row.name}</span>)}</div>
   </div>:null}
   <p className="mt-3 text-xs leading-5 text-[var(--muted)]">Maximální propad je největší pokles od předchozího vrcholu uvnitř zvoleného období, pouze z dostupných bodů. Doba obnovy se počítá od vrcholu k prvnímu dosažení stejné úrovně. CAGR se zobrazuje až od 365 dní. *Volatilita je anualizovaná výběrová směrodatná odchylka logaritmických změn (252 obchodních dní), nejméně 20 změn a bez mezery delší než 7 dní; kratší chybějící relace nemusí být odhaleny. Nejde o predikci ani skutečný maximální intradenní propad.</p>
 </section>;
}
