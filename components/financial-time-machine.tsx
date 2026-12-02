"use client";
import {useMemo,useState} from "react";
import {buildHistoricalAgePoints,historicalAge,historicalGoalContext,type HistoricalGoal} from "@/lib/shared/historical-age";
import {compareTimeMachineEvidence,latestEvidenceDate,selectTimeMachineEvidence,type TimeMachinePoint,type TimeMachineFlow,type TimeMachineReconstruction} from "@/lib/shared/time-machine";
import {HistoricalSaleScenarios} from "@/components/historical-sale-scenarios";
import {HistoricalInstrumentEvidence} from "@/components/historical-instrument-evidence";
import {providerLabel} from "@/lib/provider-visuals";
const money=(value:number|null)=>value===null?"Nedoloženo":value.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const percent=(value:number|null)=>value===null?"Nedoloženo":value.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function FinancialTimeMachine({points,flows,reconstruction,asOf,birthDate,goal}:{points:readonly TimeMachinePoint[];flows:readonly TimeMachineFlow[];reconstruction:readonly TimeMachineReconstruction[];asOf:string;birthDate:string|null;goal:HistoricalGoal}){
 const latest=useMemo(()=>latestEvidenceDate(asOf,[points,flows,reconstruction]),[asOf,points,flows,reconstruction]);
 const [date,setDate]=useState(latest);
 const agePoints=useMemo(()=>buildHistoricalAgePoints(birthDate,asOf,points),[birthDate,asOf,points]);
 const selectedAge=historicalAge(birthDate,date,asOf);
 const goalContext=historicalGoalContext(birthDate,goal,asOf);
 const [compare,setCompare]=useState(false);
 const [startDate,setStartDate]=useState(latest);
 const evidence=useMemo(()=>selectTimeMachineEvidence(date,asOf,points,flows,reconstruction),[date,asOf,points,flows,reconstruction]);
 const start=useMemo(()=>compare?selectTimeMachineEvidence(startDate,asOf,points,flows,reconstruction):null,[compare,startDate,asOf,points,flows,reconstruction]);
 const comparison=useMemo(()=>compareTimeMachineEvidence(start,evidence),[start,evidence]);
 const signedMoney=(n:number|null)=>n===null?"Nedoloženo":(n>0?"+":"")+money(n);
 const signedNumber=(n:number|null,suffix:string)=>n===null?"Nedoloženo":(n>0?"+":"")+n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+suffix;
 return <section aria-label="Finanční časostroj" className="space-y-4">
  <div className="flex flex-wrap items-end gap-3">
   <label className="text-xs font-semibold">Historické datum<input type="date" className="finance-field mt-1 block" max={asOf} value={date} onChange={event=>setDate(event.target.value)}/></label>
   <button type="button" className="finance-action" onClick={()=>setDate(latest)}>Poslední dostupný den</button>
  </div>
  <section aria-label="Časostroj podle věku" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h3 className="font-semibold">Časostroj podle věku</h3>
   {!birthDate?<p className="text-xs text-[var(--muted)]">Pro zobrazení věku nastav datum narození ve <a href="/simulator#age-goal-heading" className="text-[var(--accent)] underline">finančním simulátoru</a>.</p>:<>
    <p data-time-machine-age="" className="text-sm font-semibold">{selectedAge===null?"Věk k tomuto datu není dostupný":selectedAge+" let k vybranému datu"}</p>
    <label className="block text-xs font-semibold">Přejít na věkový milník
     <select aria-label="Přejít na věkový milník" className="finance-field mt-1 block w-full max-w-sm" value={agePoints.some(p=>p.date===date)?date:""} onChange={event=>{if(event.target.value)setDate(event.target.value);}} disabled={!agePoints.length}>
      <option value="">Vyber dostupný věk</option>
      {agePoints.map(p=><option key={p.age} value={p.date}>{p.age} let · {p.date}</option>)}
     </select>
    </label>
    <p className="text-xs leading-5 text-[var(--muted)]">Pouze poslední bod s úplným pokrytím v každém věku, nikoli automaticky narozeniny. Mezery se nedopočítávají.</p>
   </>}
   {goalContext?<div className="rounded-lg bg-[var(--panel-soft)] p-3 text-xs leading-5">
    <p className="font-semibold">Uložený cíl: {goalContext.targetAge} let · {goalContext.targetDate}</p>
    <p>Potřebný kapitál v dnešních Kč: <strong data-time-machine-goal="">{money(goalContext.targetCapitalTodayCzk)}</strong></p>
    <p className="text-[var(--muted)]">{goalContext.targetReachedByCalendar?"Cílový věk již nastal; to neznamená dosažení finančního cíle. ":""}Historické nominální hodnoty bez inflačního přepočtu nesrovnáváme s cílem v dnešní kupní síle. Projekce zůstává v simulátoru.</p>
   </div>:null}
  </section>
  {!evidence?<p role="status" className="text-sm text-[var(--warning)]">Vyber platné datum nejpozději dnes.</p>:<>
   <p role="status" className="text-xs text-[var(--muted)]">Vybrané datum: {evidence.date}</p>
   <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {[
     ["Hodnota podle historické řady",money(evidence.valueCzk),"Pouze při úplném pokrytí v existující řadě; může obsahovat dříve evidované hodnoty.", "value"],
     ["Orientační hodnota účtů",money(evidence.estimateCzk),"Oddělený odhad, nikoli potvrzená celková hodnota.", "estimate"],
     ["Známé čisté vklady",money(evidence.contributionsCzk),evidence.contributionsThrough?"Poslední doložený kumulativní údaj: "+evidence.contributionsThrough+". Nejde o zůstatek hotovosti.":"Chybí známý údaj k tomuto nebo dřívějšímu datu.", "flows"],
     ["P/L podle historické řady",money(evidence.profitCzk),"Pouze při úplném pokrytí a bez známé blokující mezery.", "profit"],
     ["Výnos podle historické řady",percent(evidence.returnPct),"Jednoduchý výnos vůči přiřazenému kapitálu, nikoli XIRR.", "return"],
     ["Rekonstruované pozice",money(evidence.reconstructionCzk),evidence.pricedAssets===null?"K tomuto dni chybí rekonstrukce.":evidence.pricedAssets+" oceněných instrumentů"+(evidence.exactPricedAssets===null?"":", z toho "+evidence.exactPricedAssets+" s cenou v daný den a "+evidence.carriedPricedAssets+" se starší cenou; "+evidence.unpricedAssets+" známých nenulových množství bez použitelného ocenění")+". Bez hotovosti a vyřazených instrumentů.", "reconstruction"],
    ].map(([label,value,hint,id])=><div key={id} data-time-machine-metric={id} className="rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] p-3">
     <p className="text-xs text-[var(--muted)]">{label}</p><p data-time-machine-value="" className="mt-2 text-lg font-semibold tabular-nums">{value}</p><p className="mt-2 text-xs leading-5 text-[var(--muted)]">{hint}</p>
    </div>)}
   </div>
   <div className="rounded-xl border border-[var(--border)] p-3 text-xs leading-5">
    <p className="font-semibold">Pokrytí historické řady</p>
    <p className="text-[var(--muted)]">{evidence.hasChartPoint?"Dostupní poskytovatelé: "+(evidence.knownProviders.map(providerLabel).join(", ")||"žádní")+". Chybějící: "+(evidence.missingProviders.map(providerLabel).join(", ")||"žádní evidovaní")+".":"Pro vybraný den není bod historické řady."}</p>
    <p className="text-[var(--muted)]">Jednotlivé druhy hodnot se nesčítají. Nejde o kompletní historické čisté jmění ani o stav všech účtů ve stejném okamžiku. Historie může být neúplná.</p>
   </div>
   <section aria-label="Porovnání historických dat" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h3 className="font-semibold">Porovnání historických dat</h3>
     <button type="button" aria-expanded={compare} className="finance-action" onClick={()=>{if(!compare)setStartDate(date);setCompare(value=>!value);}}>{compare?"Skrýt porovnání":"Porovnat dvě data"}</button>
    </div>
    {compare?<div className="space-y-3">
     <div className="flex flex-wrap items-end gap-3">
      <label className="text-xs font-semibold">Počáteční datum<input type="date" className="finance-field mt-1 block" max={date} value={startDate} onChange={event=>setStartDate(event.target.value)}/></label>
      <p className="text-xs text-[var(--muted)]">Koncové datum: {date} (hlavní výběr nahoře)</p>
     </div>
     {!comparison||!start?<p role="status" className="text-xs text-[var(--warning)]">Počáteční datum musí být platné a nesmí být později než koncové.</p>:<>
      <p className="text-xs leading-5 text-[var(--muted)]">Rozdíl mezi koncovým a počátečním stavem evidence. Nejde o výkonnost za období: změna hodnoty obsahuje i peněžní pohyby. Ani shodné platformy nezaručují shodnou množinu účtů či úplný import.</p>
      {!comparison.sameProviderCoverage?<p role="status" className="text-xs text-[var(--warning)]">Hodnoty nebo pokrytí poskytovatelů nejsou srovnatelné; změnu hodnoty a P/L nevyčíslujeme.</p>:null}
      <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[560px] text-left">
       <thead><tr><th>Ukazatel</th><th>{start.date}</th><th>{date}</th><th>Rozdíl</th></tr></thead>
       <tbody>{[
        ["value","Hodnota podle historické řady",money(start.valueCzk),money(evidence.valueCzk),signedMoney(comparison.valueChangeCzk)],
        ["flows","Známé kumulativní čisté vklady",money(start.contributionsCzk),money(evidence.contributionsCzk),signedMoney(comparison.contributionsChangeCzk)],
        ["profit","Kumulativní P/L",money(start.profitCzk),money(evidence.profitCzk),signedMoney(comparison.profitChangeCzk)],
        ["return","Jednoduchý kumulativní výnos",percent(start.returnPct),percent(evidence.returnPct),signedNumber(comparison.returnChangePoints," p. b.")],
       ].map(([id,label,a,b,delta])=><tr key={id} data-time-comparison={id}><td>{label}</td><td className="tabular-nums">{a}</td><td className="tabular-nums">{b}</td><td data-time-comparison-delta="" className="font-semibold tabular-nums">{delta}</td></tr>)}</tbody>
      </table></div>
      <p className="text-xs text-[var(--muted)]">Relativní změna hodnoty (nikoli výnos za období): <strong>{signedNumber(comparison.valueChangePct," %")}</strong>. Známé vklady vycházejí z evidovaných pohybů do zvolených dat; úplnost historie není potvrzena. Rekonstrukci pozic neporovnáváme, protože se může měnit množina oceněných instrumentů.</p>
     </>}
    </div>:null}
   </section>
   <HistoricalInstrumentEvidence key={date} date={date}/>
   <HistoricalSaleScenarios key={"sale:"+date} date={date}/>
  </>}
 </section>;
}
