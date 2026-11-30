"use client";
import {useMemo,useState} from "react";
import {portfolioRiskAdjusted} from "@/lib/shared/portfolio-risk-adjusted";
import type {calculateDietzReport} from "@/lib/shared/portfolio-dietz";
const fmt=(n:number|null,suffix="")=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+suffix;
export function PortfolioRiskAdjustedPanel({report}:{report:ReturnType<typeof calculateDietzReport>}){
 const [rate,setRate]=useState("0");
 const parsed=rate.trim()===""?NaN:Number(rate.replace(",","."));
 const data=useMemo(()=>{
   try{return {result:portfolioRiskAdjusted(report,parsed),error:null};}
   catch(error){return {result:null,error:error instanceof Error?error.message:String(error)};}
 },[report,parsed]);
 const d=data.result;
 return <section className="space-y-3 rounded-xl border border-[var(--border)] p-3" data-portfolio-risk-adjusted>
   <div className="flex flex-wrap items-end justify-between gap-2">
     <div><h3 className="text-sm font-semibold">Výnos vzhledem k riziku</h3><p className="text-xs text-[var(--muted)]">Řetězený Modified Dietz · odhad, nikoli přesný TWR</p></div>
     <label className="text-xs">Roční referenční sazba (%)<input value={rate} onChange={e=>setRate(e.target.value)} inputMode="decimal" aria-label="Roční referenční sazba pro Sharpe a Sortino" className="finance-field mt-1 block h-9 w-36"/></label>
   </div>
   {!d?<p role="status" className="text-xs text-[var(--warning)]">{data.error??report.linkedReason??"Nedostatek údajů."}</p>:<>
     <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
       {([["Sharpe",fmt(d.sharpe)],["Sortino",fmt(d.sortino)],["Anualizovaná volatilita",fmt(d.volatilityPct," %")],["CAGR (odhad)",fmt(d.cagrPct," %")],["Calmar",fmt(d.calmar)]] as const).map(([label,value])=><div key={label} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value}</p></div>)}
     </div>
     <p className="text-xs text-[var(--muted)]">Sharpe, Sortino a volatilita: {d.weeklyCount} týdenních změn · {d.weeklyStart??"—"} až {d.weeklyEnd??"—"}. CAGR a Calmar: {d.wholeStart} až {d.wholeEnd}.</p>
     {d.weeklyReason?<p role="status" className="text-xs text-[var(--warning)]">{d.weeklyReason}</p>:null}
   </>}
   <p className="text-xs leading-5 text-[var(--muted)]">Používáme poslední souvislý blok doložených pátečních hodnot, bez nahrazování chybějících dat. Sharpe: průměrný týdenní nadvýnos dělený výběrovou směrodatnou odchylkou. Sortino: stejný nadvýnos dělený odmocninou průměru čtverců záporných odchylek od týdenní referenční sazby (všechny týdny). Anualizace podle 365,2425/7 týdnů. Sazba je ruční předpoklad (výchozí 0 %), nikoli aktuální bezrizikový výnos. Calmar je odhad CAGR dělený absolutním maximálním propadem za celé vybrané období, alespoň 365 dní. Nulový jmenovatel znamená nedostupný poměr. Výsledky nejsou předpověď.</p>
 </section>;
}
