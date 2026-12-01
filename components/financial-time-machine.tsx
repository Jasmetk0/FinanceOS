"use client";
import {useMemo,useState} from "react";
import {latestEvidenceDate,selectTimeMachineEvidence,type TimeMachinePoint,type TimeMachineFlow,type TimeMachineReconstruction} from "@/lib/shared/time-machine";
import {HistoricalInstrumentEvidence} from "@/components/historical-instrument-evidence";
import {providerLabel} from "@/lib/provider-visuals";
const money=(value:number|null)=>value===null?"Nedoloženo":value.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const percent=(value:number|null)=>value===null?"Nedoloženo":value.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function FinancialTimeMachine({points,flows,reconstruction,asOf}:{points:readonly TimeMachinePoint[];flows:readonly TimeMachineFlow[];reconstruction:readonly TimeMachineReconstruction[];asOf:string}){
 const latest=useMemo(()=>latestEvidenceDate(asOf,[points,flows,reconstruction]),[asOf,points,flows,reconstruction]);
 const [date,setDate]=useState(latest);
 const evidence=useMemo(()=>selectTimeMachineEvidence(date,asOf,points,flows,reconstruction),[date,asOf,points,flows,reconstruction]);
 return <section aria-label="Finanční časostroj" className="space-y-4">
  <div className="flex flex-wrap items-end gap-3">
   <label className="text-xs font-semibold">Historické datum<input type="date" className="finance-field mt-1 block" max={asOf} value={date} onChange={event=>setDate(event.target.value)}/></label>
   <button type="button" className="finance-action" onClick={()=>setDate(latest)}>Poslední dostupný den</button>
  </div>
  {!evidence?<p role="status" className="text-sm text-[var(--warning)]">Vyber platné datum nejpozději dnes.</p>:<>
   <p role="status" className="text-xs text-[var(--muted)]">Vybrané datum: {evidence.date}</p>
   <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {[
     ["Hodnota podle historické řady",money(evidence.valueCzk),"Pouze při úplném pokrytí v existující řadě; může obsahovat dříve evidované hodnoty.", "value"],
     ["Orientační hodnota účtů",money(evidence.estimateCzk),"Oddělený odhad, nikoli potvrzená celková hodnota.", "estimate"],
     ["Známé čisté vklady",money(evidence.contributionsCzk),evidence.contributionsThrough?"Poslední doložený kumulativní údaj: "+evidence.contributionsThrough+". Nejde o zůstatek hotovosti.":"Chybí známý údaj k tomuto nebo dřívějšímu datu.", "flows"],
     ["P/L podle historické řady",money(evidence.profitCzk),"Pouze při úplném pokrytí a bez známé blokující mezery.", "profit"],
     ["Výnos podle historické řady",percent(evidence.returnPct),"Jednoduchý výnos vůči přiřazenému kapitálu, nikoli XIRR.", "return"],
     ["Rekonstruované pozice",money(evidence.reconstructionCzk),evidence.pricedAssets===null?"K tomuto dni chybí rekonstrukce.":evidence.pricedAssets+" oceněných instrumentů; bez hotovosti, ceny mohou být přenesené z dřívějšího dne.", "reconstruction"],
    ].map(([label,value,hint,id])=><div key={id} data-time-machine-metric={id} className="rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] p-3">
     <p className="text-xs text-[var(--muted)]">{label}</p><p data-time-machine-value="" className="mt-2 text-lg font-semibold tabular-nums">{value}</p><p className="mt-2 text-xs leading-5 text-[var(--muted)]">{hint}</p>
    </div>)}
   </div>
   <div className="rounded-xl border border-[var(--border)] p-3 text-xs leading-5">
    <p className="font-semibold">Pokrytí historické řady</p>
    <p className="text-[var(--muted)]">{evidence.hasChartPoint?"Dostupní poskytovatelé: "+(evidence.knownProviders.map(providerLabel).join(", ")||"žádní")+". Chybějící: "+(evidence.missingProviders.map(providerLabel).join(", ")||"žádní evidovaní")+".":"Pro vybraný den není bod historické řady."}</p>
    <p className="text-[var(--muted)]">Jednotlivé druhy hodnot se nesčítají. Nejde o kompletní historické čisté jmění ani o stav všech účtů ve stejném okamžiku. Historie může být neúplná.</p>
   </div>
   <HistoricalInstrumentEvidence key={date} date={date}/>
  </>}
 </section>;
}
