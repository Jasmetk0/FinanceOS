"use client";
import {useState} from "react";
import {parseHistoricalPositions} from "@/lib/shared/historical-positions";
const fmt=(n:number|null|undefined,digits=2)=>n==null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:digits});
const money=(n:number|null|undefined)=>n==null?"—":fmt(n)+" Kč";
const pct=(n:number|null)=>n===null?"—":fmt(n)+" %";
export function HistoricalPositionComparison({start,end}:{start:string;end:string}){
 const [report,setReport]=useState<ReturnType<typeof parseHistoricalPositions>|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [onlyComparable,setOnlyComparable]=useState(false);
 async function run(){
   if(busy)return;
   setBusy(true);setError("");setReport(null);
   try{
     const response=await fetch("/api/analyst/historical-positions?"+new URLSearchParams({start,end}),{cache:"no-store"});
     if(!response.ok)throw Error("Unavailable");
     setReport(parseHistoricalPositions(await response.json(),start,end));
   }catch{setError("Detail pozic nelze bezpečně načíst (nejvýše 500 instrumentů).");}
   finally{setBusy(false);}
 }
 const rows=report?.rows.filter(r=>!onlyComparable||r.valueChangeCzk!==null)??[];
 return <section aria-label="Historické porovnání pozic" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h4 className="text-sm font-semibold">Historické porovnání pozic</h4>
  <p className="text-xs text-[var(--muted)]">{start} – {end}. Pouze čisté evidované obchody a přesné ceny. Identifikátory a částky se načítají lokálně až na vyžádání.</p>
  <button type="button" className="finance-action" disabled={busy} onClick={()=>void run()}>{busy?"Načítám…":"Načíst detail historických pozic"}</button>
  {error?<p role="alert" className="text-xs text-[var(--warning)]">{error}</p>:null}
  {report?<><p className="text-xs">Oceněné instrumenty: {report.firstCount} → {report.lastCount}; společné: {report.commonCount}.</p>
  {!report.comparableWeights?<p className="text-xs text-[var(--warning)]">Odlišná nebo chybějící oceněná množina: změna vah není srovnatelná.</p>:null}
  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={onlyComparable} onChange={e=>setOnlyComparable(e.target.checked)}/>Pouze pozice s doloženou změnou hodnoty</label>
  <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[1240px] text-left"><thead><tr><th>Instrument</th><th>Množství začátek → konec</th><th>Změna množství</th><th>Odhad hodnoty začátek</th><th>Odhad hodnoty konec</th><th>Změna hodnoty</th><th>Vliv ceny v Kč</th><th>Vliv množství</th><th>Váha začátek → konec</th><th>Změna váhy (p. b.)</th></tr></thead><tbody>{rows.map(r=><tr key={r.assetId} data-historical-position={r.assetId}><th scope="row">{r.symbol}<span className="block break-all text-[10px] font-normal text-[var(--muted)]">{r.assetId}</span></th><td>{fmt(r.first?.quantity,8)} → {fmt(r.last?.quantity,8)}</td><td>{fmt(r.quantityChange,8)}</td><td>{money(r.first?.valueCzk)}</td><td>{money(r.last?.valueCzk)}</td><td data-position-value-change>{money(r.valueChangeCzk)}</td><td data-position-price-effect>{money(r.attribution?.priceEffectCzk)}</td><td data-position-quantity-effect>{money(r.attribution?.quantityEffectCzk)}</td><td>{pct(r.firstWeight)} → {pct(r.lastWeight)}</td><td data-position-weight-change>{fmt(r.weightChangePp)}</td></tr>)}</tbody></table></div>
  {!rows.length?<p className="text-xs text-[var(--muted)]">Žádné pozice v tomto výběru.</p>:null}
  </>:null}
  {report?<details className="text-xs leading-5 text-[var(--muted)]"><summary className="cursor-pointer">Jak se počítá vliv ceny a množství?</summary><p>Cenový vliv = změna ceny v Kč × průměr počátečního a koncového množství. Množstevní vliv = změna množství × průměr počáteční a koncové ceny. Součet odpovídá změně odhadované hodnoty (s možným rozdílem zaokrouhlení). Cena v Kč zahrnuje i případný měnový vliv. Výpočet nepoužívá skutečné ceny jednotlivých obchodů, nevyjadřuje vklady, výnos ani zisk.</p></details>:null}
  <p className="text-xs leading-5 text-[var(--muted)]">Chybějící nebo neoceněný instrument není nulová pozice. Množství je čistý součet zaznamenaných obchodů, nikoli ověřená držba. Změna odhadované hodnoty není výnos. Váhy zahrnují jen oceněnou část, bez hotovosti. Výsledky se neukládají ani neposílají modelu.</p>
 </section>;
}
