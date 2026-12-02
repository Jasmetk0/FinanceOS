"use client";
import {useState} from "react";
import type {SimulatorPoint} from "@/lib/simulator/engine";
import {durationLabel} from "@/lib/simulator/engine";
import {parseIncomeYield,passiveIncomeAtPoint,passiveIncomeMilestones} from "@/lib/simulator/passive-income";
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
export function PassiveIncomeProjection({points,selectedMonth,targetMonthlyRealCzk,withdrawalRatePct}:{points:readonly SimulatorPoint[];selectedMonth:number;targetMonthlyRealCzk:number;withdrawalRatePct:number}){
 const [raw,setRaw]=useState("");
 const rate=parseIncomeYield(raw);
 const milestones=passiveIncomeMilestones(points,selectedMonth);
 const last=milestones.at(-1);
 const result=last&&rate!==null?passiveIncomeAtPoint(last,rate,targetMonthlyRealCzk,withdrawalRatePct):null;
 return <section id="passive-income-projection" aria-label="Model pasivních příjmů" className="finance-surface scroll-mt-36 space-y-3 p-4 sm:p-5">
  <h2 className="text-base font-semibold">Model pasivních příjmů</h2>
  <p className="text-xs leading-5 text-[var(--muted)]">Hypotetický roční peněžní výnos z celého modelovaného kapitálu (dividendy a úroky). Zadej vlastní sazbu; není převzata z historických výplat ani doporučena aplikací. Používáme již vypočítaný scénář vývoje portfolia, včetně vkladů, výběrů a inflace.</p>
  <label className="block text-xs font-semibold">Předpokládaný roční peněžní výnos (%)
   <input aria-label="Předpokládaný roční peněžní výnos (%)" type="number" min="0" max="100" step="any" placeholder="Zadej vlastní předpoklad" value={raw} onChange={event=>setRaw(event.target.value)} className="finance-field mt-1 block w-full max-w-sm"/>
  </label>
  {raw.trim()!==""&&rate===null?<p role="status" className="text-xs text-[var(--warning)]">Zadej sazbu od 0 do 100 %.</p>:null}
  {!result?<p className="text-xs text-[var(--muted)]">Pro zobrazení modelu potřebujeme platnou projekci a zadanou sazbu.</p>:<>
   <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {[
     ["monthly","Měsíční průměr na konci horizontu (dnešní Kč)",result.monthlyReal],
     ["nominal","Měsíční průměr na konci horizontu (budoucí Kč)",result.monthlyNominal],
     ["gap","Rozdíl do měsíčního cíle (dnešní Kč)",result.remainingReal],
     ["capital","Kapitál pro pokrytí cíle touto sazbou (dnešní Kč)",result.capitalNeededReal],
    ].map(([id,label,value])=><div key={String(id)} className="rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] p-3">
      <p className="text-xs text-[var(--muted)]">{label}</p><p data-passive-income={String(id)} className="mt-2 text-lg font-semibold tabular-nums">{money(value as number|null)}</p>
    </div>)}
   </div>
   <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[690px] text-left">
    <thead><tr><th>Horizont</th><th>Roční příjem nominálně</th><th>Roční příjem v dnešních Kč</th><th>Měsíční průměr v dnešních Kč</th><th>Samostatný model výběru v dnešních Kč</th></tr></thead>
    <tbody>{milestones.map(point=>{
      const row=passiveIncomeAtPoint(point,rate!,targetMonthlyRealCzk,withdrawalRatePct);
      return <tr key={point.month} data-passive-income-month={point.month}><td>{point.month===0?"Dnes":durationLabel(point.month)}</td><td>{money(row?.annualNominal??null)}</td><td>{money(row?.annualReal??null)}</td><td>{money(row?.monthlyReal??null)}</td><td>{money(row?.monthlyWithdrawalReal??null)}</td></tr>;
    })}</tbody>
   </table></div>
   <p className="text-xs text-[var(--muted)]">Měsíční cíl scénáře: {money(targetMonthlyRealCzk)} v dnešní kupní síle. Míra výběru {withdrawalRatePct.toLocaleString("cs-CZ")} % je alternativní pohled na čerpání, nikoli dodatečný příjem k dividendám.</p>
  </>}
  <p className="text-xs leading-5 text-[var(--muted)]">Jde o roční tempo příjmu při hodnotě kapitálu v daném bodě, dělené 12 pro měsíční průměr, ne skutečné termíny výplat. Bez daní a poplatků; sazba nemusí být dosažitelná ani stabilní. Celkové zhodnocení již může zahrnovat dividendy; tento model ho nezvyšuje, neprovádí nové výběry ani reinvestice. Pro udržitelnost čerpání použij FIRE rizikový simulátor.</p>
 </section>;
}
