"use client";

import {useMemo,useState,useSyncExternalStore} from "react";
import {DcaObservedComparison} from "./dca-observed-comparison";
import {LiveCpiReference} from "@/components/live-cpi-reference";
import {availableCzechAnnualCpi,CZECH_ANNUAL_CPI_SOURCE} from "@/lib/shared/czech-annual-cpi";
import {dcaCalendar,dcaCalendarYears,dcaEvidenceYearStatus,normalizeDcaPhases,parseDcaPhases,readDcaPhases,serverDcaPhases,subscribeDcaPhases,saveDcaPhases,summarizeDcaPlans,previewDcaIndexation,projectDcaContributions,compareDcaBudgetGrowth,compareDcaPurchasingPower,exportDcaProjectionCsv,type DcaEvidence,type DcaFrequency,type DcaIndexationSource,type LiveCpiSource} from "@/lib/shared/dca-calendar";

const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" Kč";
const frequencyLabels:Record<DcaFrequency,string>={daily:"Každý kalendářní den",weekly:"Každých 7 dní",monthly:"Každý měsíc"};
export function DcaManager({evidence}:{evidence:DcaEvidence}){
 const raw=useSyncExternalStore(subscribeDcaPhases,readDcaPhases,serverDcaPhases);
 const phases=useMemo(()=>parseDcaPhases(raw),[raw]);
 const assets=useMemo(()=>{
   const map=new Map(evidence.assets.map(a=>[a.assetId,a.label]));
   for(const p of phases)if(!map.has(p.assetId))map.set(p.assetId,p.label+" · mimo aktuální evidenci");
   return [...map.entries()];
 },[evidence.assets,phases]);
 const [selected,setSelected]=useState("");
 const [year,setYear]=useState(Number(evidence.asOf.slice(0,4)));
 const [start,setStart]=useState(evidence.asOf);
 const [frequency,setFrequency]=useState<DcaFrequency>("daily");
 const [amount,setAmount]=useState("");
 const [message,setMessage]=useState("");
 const [indexDate,setIndexDate]=useState(String(Number(evidence.asOf.slice(0,4))+1)+"-01-01");
 const [inflation,setInflation]=useState("");
 const cpiRows=useMemo(()=>availableCzechAnnualCpi(evidence.asOf),[evidence.asOf]);
 const [cpiYear,setCpiYear]=useState<number|null>(null);
 const cpi=cpiRows.find(row=>row.year===cpiYear)??cpiRows.at(-1);
 const [copiedCpi,setCopiedCpi]=useState<number|null>(null);
 const [copiedLiveCpi,setCopiedLiveCpi]=useState<LiveCpiSource|null>(null);
 const [roundTo,setRoundTo]=useState("1");
 const [projectionYears,setProjectionYears]=useState(5);
 const calendarYears=useMemo(()=>dcaCalendarYears(phases,evidence,projectionYears,year),[phases,evidence,projectionYears,year]);
 const yearStatus=dcaEvidenceYearStatus(evidence,year);
 const evidenceNotice=yearStatus==="outside"?"Historie nákupů tohoto roku nebyla načtena. Zobrazen je pouze plán; chybějící evidence neznamená nulové nákupy.":yearStatus==="future"?"Budoucí rok: zobrazen je pouze plán, nikoli uskutečněné nákupy.":yearStatus==="partial"?"Historie nákupů je načtena pouze do "+evidence.asOf+". Ani načtená evidence nemusí být úplná.":"Načtená historie nemusí obsahovat všechny nákupy.";

 const [annualGrowth,setAnnualGrowth]=useState("0");
 const [assumedInflation,setAssumedInflation]=useState("2");
 const [exportMessage,setExportMessage]=useState("");
 const projection=useMemo(()=>{try{return projectDcaContributions(phases,evidence.asOf,Math.min(projectionYears,2201-Number(evidence.asOf.slice(0,4))));}catch(error){if(error instanceof RangeError)return null;throw error;}},[phases,evidence.asOf,projectionYears]);
 const comparison=useMemo(()=>projection?compareDcaBudgetGrowth(projection,annualGrowth.trim()===""?NaN:Number(annualGrowth.replace(",","."))):null,[projection,annualGrowth]);
 const realComparison=useMemo(()=>comparison?compareDcaPurchasingPower(comparison,assumedInflation.trim()===""?NaN:Number(assumedInflation.replace(",","."))):null,[comparison,assumedInflation]);
 const csv=useMemo(()=>projection?exportDcaProjectionCsv(projection,evidence.asOf,
   annualGrowth.trim()===""?NaN:Number(annualGrowth.replace(",",".")),
   assumedInflation.trim()===""?NaN:Number(assumedInflation.replace(",","."))):null,[projection,evidence.asOf,annualGrowth,assumedInflation]);
 function downloadProjection(){
   if(!csv)return;
   let url:string|undefined;
   let anchor:HTMLAnchorElement|undefined;
   try{
     url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
     anchor=document.createElement("a");
     anchor.href=url;
     anchor.download="financeos-dca-vyhled-"+evidence.asOf+".csv";
     document.body.append(anchor);
     anchor.click();
     setExportMessage("CSV připraveno ke stažení.");
   }catch{setExportMessage("CSV se nepodařilo připravit.");}
   finally{
     anchor?.remove();
     if(url){const objectUrl=url;window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);}
   }
 }
 const summary=useMemo(()=>summarizeDcaPlans(phases,year,evidence.asOf,evidence.months),[phases,year,evidence]);
 const inflationValue=inflation.trim()===""?NaN:Number(inflation.replace(",","."));
 const indexSource:DcaIndexationSource=copiedLiveCpi??(copiedCpi===null?{kind:"manual"}:{kind:"czso-annual-cpi",year:copiedCpi,snapshot:"2020-2025"});
 const indexed=previewDcaIndexation(phases,selected,indexDate,evidence.asOf,inflationValue,Number(roundTo),indexSource);
 const selectedPhases=phases.filter(p=>p.assetId===selected);
 const assetLabel=assets.find(([id])=>id===selected)?.[1];
 const numeric=amount.trim()===""?NaN:Number(amount.replace(",","."));
 const candidate=normalizeDcaPhases([{assetId:selected,label:assetLabel,start,frequency,amountCzk:numeric}])[0];
 const calendar=useMemo(()=>selected?dcaCalendar(phases,selected,year,evidence.asOf,evidence.months):[],[phases,selected,year,evidence]);
 const total=calendar.reduce((s,r)=>s+r.plannedCzk,0);
 const due=calendar.reduce((s,r)=>s+r.dueCzk,0);
 const recorded=calendar.some(r=>r.recordedCzk!==null)?calendar.reduce((s,r)=>s+(r.recordedCzk??0),0):null;
 const missing=calendar.reduce((s,r)=>s+r.unpricedCount,0);
 return <div className="space-y-4" data-dca-manager>
   <p className="text-xs leading-5 text-[var(--muted)]">Vytvoř plán pro konkrétní evidovaný instrument. Nová fáze platí od zadaného dne a ukončí předchozí fázi stejného instrumentu. Částka 0 Kč znamená pozastavení. Plán je kalendářní, ne burzovní, a nespouští žádné obchody.</p>
   <form className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_155px_minmax(0,1fr)_130px_auto] xl:items-end" onSubmit={event=>{
     event.preventDefault();if(!candidate||!assetLabel)return;
     const existing=phases.some(p=>p.assetId===selected&&p.start===start);
     if(!existing&&phases.length>=500){setMessage("Dosažen limit 500 fází.");return;}
     const prior=phases.find(p=>p.assetId===selected&&p.start===start);
     // A manual amount/frequency change must not retain an obsolete calculation.
     const next=prior?.indexation&&prior.amountCzk===candidate.amountCzk&&prior.frequency===candidate.frequency?{...candidate,indexation:prior.indexation}:candidate;
     saveDcaPhases([...phases.filter(p=>p.assetId!==selected||p.start!==start),next]);setMessage("Fáze uložena.");
   }}>
     <label className="min-w-0 text-xs">Instrument
       <select aria-label="Instrument DCA" value={selected} onChange={e=>{setSelected(e.target.value);setMessage("");}} className="finance-field mt-1 h-10 w-full">
         <option value="">Vyber instrument</option>{assets.map(([id,label])=><option key={id} value={id}>{label}</option>)}
       </select>
     </label>
     <label className="text-xs">Platí od<input type="date" min="1900-01-01" max="2200-12-31" value={start} onChange={e=>setStart(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
     <label className="min-w-0 text-xs">Frekvence<select value={frequency} onChange={e=>setFrequency(e.target.value as DcaFrequency)} className="finance-field mt-1 h-10 w-full">
       {Object.entries(frequencyLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
     </select></label>
     <label className="text-xs">Částka (Kč)<input aria-label="Částka fáze DCA (Kč)" value={amount} inputMode="decimal" onChange={e=>setAmount(e.target.value)} placeholder="250" className="finance-field mt-1 h-10 w-full"/></label>
     <button type="submit" disabled={!candidate||!assetLabel} className="finance-action finance-action-primary disabled:opacity-40">Uložit fázi</button>
   </form>
   <p role="status" className="text-xs text-[var(--muted)]">{message}</p>
   {phases.length?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Souhrn DCA">
     <div className="flex flex-wrap items-center justify-between gap-2">
       <p className="text-sm font-semibold">Souhrn všech DCA plánů</p>
       <label className="flex items-center gap-2 text-xs">Souhrnný rok<select aria-label="Souhrnný rok DCA" value={year} onChange={e=>setYear(Number(e.target.value))} className="finance-field h-9">
         {calendarYears.map(y=><option key={y} value={y}>{y}</option>)}
       </select></label>
     </div>
     <p role="status" className="text-xs text-[var(--muted)]">{evidenceNotice}</p>
     <div className="grid gap-2 sm:grid-cols-3">
       {([["Roční plán celkem",summary.plannedCzk],["Plán do data",summary.dueCzk],["Doložené nákupy",summary.recordedCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value)}</p></div>)}
     </div>
     <div className="grid grid-cols-6 gap-1 sm:grid-cols-12" aria-label="Měsíční plán všech instrumentů">
       {summary.monthly.map(row=><div key={row.month} className="min-w-0 text-center">
         <div className="flex h-20 items-end justify-center"><span className="w-full max-w-8 rounded-t bg-[var(--accent)]/70" style={{height:(100*row.plannedCzk/Math.max(1,...summary.monthly.map(m=>m.plannedCzk)))+"%"}} /></div>
         <p className="mt-1 text-[10px] text-[var(--muted)]">{row.month.slice(5)}</p>
         <p className="break-words text-[10px] tabular-nums">{money(row.plannedCzk)}</p>
       </div>)}
     </div>
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
       <table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Instrument</th><th className="text-right">Roční plán</th><th className="text-right">Plán do data</th><th className="text-right">Evidované nákupy</th></tr></thead>
         <tbody>{summary.assets.map(a=><tr key={a.assetId}><td><button type="button" className="text-left text-[var(--accent)] hover:underline" onClick={()=>setSelected(a.assetId)}>{a.label}</button></td><td className="text-right">{money(a.plannedCzk)}</td><td className="text-right">{money(a.dueCzk)}</td><td className="text-right">{money(a.recordedCzk)}</td></tr>)}</tbody>
       </table>
     </div>
     <p className="text-xs leading-5 text-[var(--muted)]">Pouze instrumenty s uloženým plánem. Součet evidovaných nákupů je dílčí evidence, nikoliv potvrzení splnění. {summary.unpricedCount} nákupů bez použitelné částky; {summary.dueMonthsWithoutPricedEvidence} kombinací instrumentu a měsíce s plánem do data, ale bez doložené částky nákupu.</p>
   </section>:null}
   {phases.length?<DcaObservedComparison phases={phases} evidence={evidence}/>:null}
   {phases.length?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Víceletý výhled DCA">
     <div className="flex flex-wrap items-center justify-between gap-2">
       <div><p className="text-sm font-semibold">Víceletý výhled DCA</p><p className="text-xs text-[var(--muted)]">Budoucí plánované nákupy od následujícího dne · bez výnosu</p></div>
       <label className="flex items-center gap-2 text-xs">Horizont<select aria-label="Horizont výhledu DCA" value={projectionYears} onChange={e=>setProjectionYears(Number(e.target.value))} className="finance-field h-9">
         {[3,5,10,20,30].map(n=><option key={n} value={n}>{n} kalendářních let</option>)}
       </select></label>
     </div>
     {projection?<><div className="grid gap-2 sm:grid-cols-2">
       <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Zbývá v tomto roce</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(projection[0]?.remainingCzk??0)}</p></div>
       <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Celkem do konce výhledu</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(projection.at(-1)?.cumulativeCzk??0)}</p></div>
     </div>
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
       <table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Rok</th><th className="text-right">Celoroční plán</th><th className="text-right">Budoucí plán</th><th className="text-right">Kumulativně</th></tr></thead>
         <tbody>{projection.map(row=><tr key={row.year}><td>{row.year}</td><td className="text-right tabular-nums">{money(row.annualCzk)}</td><td className="text-right tabular-nums">{money(row.remainingCzk)}</td><td className="text-right tabular-nums">{money(row.cumulativeCzk)}</td></tr>)}</tbody>
       </table>
     </div>
     <div className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Scénář růstu rozpočtu DCA">
       <div className="flex flex-wrap items-end justify-between gap-2">
         <div><p className="text-sm font-semibold">Porovnání růstu rozpočtu</p><p className="text-xs text-[var(--muted)]">Hypotetická změna nad rámec uložených fází</p></div>
         <label className="text-xs">Roční změna (%)<input aria-label="Roční změna rozpočtu DCA" inputMode="decimal" value={annualGrowth} onChange={e=>setAnnualGrowth(e.target.value)} className="finance-field mt-1 h-9 w-28"/></label>
       </div>
       {comparison?<><div className="grid gap-2 sm:grid-cols-3">
         {([["Uložený plán",comparison.at(-1)?.baseCumulativeCzk],["Modelový rozpočet",comparison.at(-1)?.scenarioCumulativeCzk],["Rozdíl",comparison.at(-1)?.differenceCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value??null)}</p></div>)}
       </div>
       <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
         <table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Rok</th><th className="text-right">Uložený plán</th><th className="text-right">Modelový rozpočet</th><th className="text-right">Kumulativní rozdíl</th></tr></thead>
           <tbody>{comparison.map(row=><tr key={row.year}><td>{row.year}</td><td className="text-right tabular-nums">{money(row.baseCzk)}</td><td className="text-right tabular-nums">{money(row.scenarioCzk)}</td><td className="text-right tabular-nums">{money(row.differenceCzk)}</td></tr>)}</tbody>
         </table>
       </div></>:<p role="status" className="text-xs text-[var(--muted)]">Zadej roční změnu od −10 do 10 %; příliš velký výsledek nelze bezpečně vyčíslit.</p>}
       <p className="text-xs leading-5 text-[var(--muted)]">První rok beze změny, od dalšího ledna se procento každoročně skládá na celkový roční plán. Budoucí uložené změny jsou již v základu, proto se může navýšení sčítat s nimi. Zaokrouhluje se celý roční rozpočet na haléře, ne jednotlivé obchody. Scénář není uložen, neplánuje obchody a neobsahuje výnosy ani skutečnou inflaci.</p>
     </div>
     <div className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Kupní síla budoucích vkladů DCA">
       <div className="flex flex-wrap items-end justify-between gap-2">
         <div><p className="text-sm font-semibold">Kupní síla budoucích vkladů</p><p className="text-xs text-[var(--muted)]">V cenách roku {evidence.asOf.slice(0,4)}</p></div>
         <label className="text-xs">Modelová roční inflace (%)<input aria-label="Modelová roční inflace DCA" inputMode="decimal" value={assumedInflation} onChange={e=>setAssumedInflation(e.target.value)} className="finance-field mt-1 h-9 w-28"/></label>
       </div>
       {realComparison?<><div className="grid gap-2 sm:grid-cols-3">
         {([["Uložený plán reálně",realComparison.at(-1)?.baseRealCumulativeCzk],["Modelový rozpočet reálně",realComparison.at(-1)?.scenarioRealCumulativeCzk],["Reálný rozdíl",realComparison.at(-1)?.differenceRealCzk]] as const).map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value??null)}</p></div>)}
       </div>
       <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
         <table className="finance-data-table w-full min-w-[560px] text-left"><thead><tr><th>Rok</th><th className="text-right">Reálný uložený plán</th><th className="text-right">Reálný scénář</th><th className="text-right">Kumulativní reálný rozdíl</th></tr></thead>
           <tbody>{realComparison.map(row=><tr key={row.year}><td>{row.year}</td><td className="text-right tabular-nums">{money(row.baseRealCzk)}</td><td className="text-right tabular-nums">{money(row.scenarioRealCzk)}</td><td className="text-right tabular-nums">{money(row.differenceRealCzk)}</td></tr>)}</tbody>
         </table>
       </div></>:<p role="status" className="text-xs text-[var(--muted)]">Zadej platný scénář růstu rozpočtu a inflaci od −10 do 20 %.</p>}
       <p className="text-xs leading-5 text-[var(--muted)]">Každý roční rozpočet se přepočítá na cenovou hladinu prvního roku a až poté se částky sčítají. Inflace je modelový předpoklad (výchozí 2 %), nikoliv aktuální statistika ČSÚ. Jde o roční aproximaci kupní síly vkladů, nikoli výnos ani reálnou budoucí hodnotu portfolia.</p>
     </div>
     <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
       <div><p className="text-sm font-semibold">Export výhledu</p><p className="text-xs text-[var(--muted)]">CSV · roční součty v Kč, modelové předpoklady a kupní síla · bez názvů instrumentů</p></div>
       <button type="button" className="finance-action" disabled={!csv} onClick={downloadProjection}>Stáhnout výhled DCA (CSV)</button>
       <p role="status" className="w-full text-xs text-[var(--muted)]">{exportMessage}</p>
       {!csv?<p className="w-full text-xs text-[var(--muted)]">Pro export je nutný platný scénář a modelová inflace.</p>:null}
     </div>
     <p className="text-xs leading-5 text-[var(--muted)]">Výhled respektuje uložené budoucí fáze, přestupné roky a pozastavení. První rok je částečný, dnešní termín se považuje za již splatný. Poslední fáze pokračuje do další změny. Nejde o předpověď hodnoty portfolia, potvrzení nákupů ani automatické navyšování podle inflace.</p></>:<p role="alert" className="text-sm text-[var(--warning)]">Výhled nelze bezpečně vyčíslit v haléřích nebo je mimo podporovaný kalendář. Zkrať horizont či uprav plánované částky. Uložený plán se nezměnil; export výhledu není dostupný.</p>}
   </section>:null}
   {selected?<>
     <div className="rounded-xl border border-[var(--border)] p-3">
       <p className="text-sm font-semibold">Časová osa plánu</p>
       {selectedPhases.length?<div className="mt-2 divide-y divide-[var(--border)]">
         {selectedPhases.map(p=><div key={p.start} className="flex flex-wrap items-center justify-between gap-2 py-2">
           <div><p className="text-sm font-semibold">{p.start} · {p.amountCzk===0?"Pozastaveno":money(p.amountCzk)}</p><p className="text-xs text-[var(--muted)]">{frequencyLabels[p.frequency]}</p>{p.indexation?<p className="text-xs text-[var(--muted)]">Inflační úprava: {money(p.indexation.baseAmountCzk)} · {p.indexation.ratePct.toLocaleString("cs-CZ")} % · zaokrouhlení na {money(p.indexation.roundToCzk)} · {p.indexation.source.kind==="czso-annual-cpi"?<>ČSÚ {p.indexation.source.year} (<a href={CZECH_ANNUAL_CPI_SOURCE.url} target="_blank" rel="noreferrer" className="underline">roční průměr</a>)</>:p.indexation.source.kind==="czso-annual-cpi-live"?<>ČSÚ DataStat {p.indexation.source.year} · ověřeno {p.indexation.source.verifiedAt}</>:"vlastní sazba"} · výpočet k {p.indexation.asOf}</p>:null}</div>
           <div className="flex gap-2"><button type="button" className="finance-action" aria-label={"Upravit fázi "+p.start} onClick={()=>{setStart(p.start);setAmount(String(p.amountCzk));setFrequency(p.frequency);}}>Upravit</button>
             <button type="button" className="finance-action" aria-label={"Odstranit fázi "+p.start} onClick={()=>saveDcaPhases(phases.filter(x=>x.assetId!==selected||x.start!==p.start))}>Odstranit</button></div>
         </div>)}
       </div>:<p className="mt-2 text-xs text-[var(--muted)]">Zatím žádné fáze tohoto instrumentu.</p>}
     </div>
     <section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Inflační úprava DCA">
       <p className="text-sm font-semibold">Navýšení nebo snížení podle zadané inflace</p>
       <p className="text-xs leading-5 text-[var(--muted)]">Jednorázový návrh nové budoucí fáze podle zadané hodnoty inflace. Můžeš využít vestavěnou nebo výslovně načtenou historickou sazbu ČSÚ; nejde o předpověď ani automatickou změnu plánu. Datum musí být po dnešku i po poslední uložené fázi. U týdenní a měsíční frekvence se tím změní kotva termínů.</p>
       <div className="rounded-xl border border-[var(--border)] p-3 space-y-2" aria-label="Historická roční inflace ČSÚ" role="region">
         <p className="text-xs font-semibold">Průměrná roční míra inflace v ČR · ČSÚ</p>
         {cpi?<div className="flex flex-wrap items-end gap-3">
           <label className="text-xs">Rok<select aria-label="Rok referenční inflace ČSÚ" value={cpi.year} onChange={e=>setCpiYear(Number(e.target.value))} className="finance-field mt-1 h-9 block">
             {[...cpiRows].reverse().map(row=><option key={row.year} value={row.year}>{row.year}</option>)}
           </select></label>
           <p data-cpi-reference className="text-xl tabular-nums font-semibold">{cpi.ratePct.toLocaleString("cs-CZ",{minimumFractionDigits:1})} %</p>
           <button type="button" className="finance-action" onClick={()=>{setInflation(String(cpi.ratePct));setCopiedCpi(cpi.year);setCopiedLiveCpi(null);}}>Použít jako zadanou sazbu</button>
         </div>:<p className="text-xs text-[var(--muted)]">Pro tento datumový řez není referenční sada dostupná.</p>}
         <p className="text-xs leading-5 text-[var(--muted)]">Vestavěná ověřená sada 2020–{CZECH_ANNUAL_CPI_SOURCE.throughYear}. Neobnovuje se automaticky. Roční průměr není meziroční prosincová inflace ani prognóza. Pro novější roky využij živou referenční sadu nebo vlastní ověřenou hodnotu. <a href={CZECH_ANNUAL_CPI_SOURCE.url} target="_blank" rel="noreferrer" className="underline">Oficiální tabulky ČSÚ ↗</a></p>
       </div>
       <LiveCpiReference asOf={evidence.asOf} onSelect={source=>{setInflation(String(source.observedRatePct));setCopiedCpi(null);setCopiedLiveCpi(source);}}/>
       <div className="grid gap-2 sm:grid-cols-3">
         <label className="text-xs">Nová fáze od<input type="date" value={indexDate} onChange={e=>setIndexDate(e.target.value)} className="finance-field mt-1 h-10 w-full"/></label>
         <label className="text-xs">Zadaná inflace (%)<input aria-label="Zadaná inflace DCA (%)" value={inflation} inputMode="decimal" onChange={e=>{setInflation(e.target.value);setCopiedCpi(null);setCopiedLiveCpi(null);}} placeholder="např. 4" className="finance-field mt-1 h-10 w-full"/></label>
         <label className="text-xs">Zaokrouhlit na<select aria-label="Zaokrouhlení inflační úpravy DCA" value={roundTo} onChange={e=>setRoundTo(e.target.value)} className="finance-field mt-1 h-10 w-full">
           {[0.01,1,5,10,50,100].map(n=><option key={n} value={n}>{money(n)}</option>)}
         </select></label>
       </div>
       {copiedLiveCpi?<p className="text-xs text-[var(--muted)]">Převzatá živá sazba ČSÚ za {copiedLiveCpi.year} · ověřeno {copiedLiveCpi.verifiedAt}. Potvrzení uloží lokální evidenci původu spolu s výpočtem.</p>:null}
       {copiedCpi!==null?<p className="text-xs text-[var(--muted)]">Zadaná sazba převzata z průměrné roční inflace ČSÚ za {copiedCpi}. Zatím jde pouze o návrh; potvrzená fáze uchová použitou sazbu, původní částku, zaokrouhlení i referenční rok.</p>:null}
       {indexed?<div className="flex flex-wrap items-center justify-between gap-3">
         <div><p className="text-xs text-[var(--muted)]">Navrhovaná částka od {indexed.start}</p><p className="text-xl font-semibold tabular-nums">{money(indexed.amountCzk)} <span className="text-xs font-normal text-[var(--muted)]">{frequencyLabels[indexed.frequency]}</span></p></div>
         <button type="button" className="finance-action finance-action-primary" onClick={()=>{saveDcaPhases([...phases,indexed]);setMessage("Budoucí fáze uložena.");}}>Potvrdit novou fázi</button>
       </div>:<p className="text-xs text-[var(--muted)]">Vyber budoucí datum za poslední aktivní fází, zadej inflaci od −50 do 100 % a platné zaokrouhlení.</p>}
     </section>
     <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Roční kalendář</p>
       <label className="flex items-center gap-2 text-xs">Rok<select aria-label="Rok kalendáře DCA" value={year} onChange={e=>setYear(Number(e.target.value))} className="finance-field h-9">
         {calendarYears.map(y=><option key={y} value={y}>{y}</option>)}
       </select></label></div>
     <p role="status" className="text-xs text-[var(--muted)]">{evidenceNotice}</p>
     <div className="grid gap-2 sm:grid-cols-3">
       {[[ "Plán za celý rok",total],["Plán do "+evidence.asOf,due],["Evidované nákupy",recorded]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{money(value as number|null)}</p></div>)}
     </div>
     <div className="finance-scrollbar overflow-x-auto rounded-xl border border-[var(--border)]">
       <table className="finance-data-table w-full min-w-[690px] text-left"><thead><tr><th>Měsíc</th><th className="text-right">Celý plán</th><th className="text-right">Plán do data</th><th className="text-right">Evidované nákupy</th><th className="text-right">Rozdíl dle evidence</th><th>Chybí částka</th></tr></thead>
         <tbody>{calendar.map(r=><tr key={r.month}><td>{r.month}</td><td className="text-right tabular-nums">{money(r.plannedCzk)}</td><td className="text-right tabular-nums">{money(r.dueCzk)}</td><td className="text-right tabular-nums">{money(r.recordedCzk)}</td><td className="text-right tabular-nums">{money(r.differenceCzk)}</td><td>{r.unpricedCount}</td></tr>)}</tbody>
       </table>
     </div>
     <p className="text-xs leading-5 text-[var(--muted)]">Kalendář používá UTC. U měsíčního plánu je den první fáze kotvou, v kratším měsíci se použije poslední den. Evidované nákupy zahrnují všechny nákupy stejného instrumentu v daném měsíci do {evidence.asOf}, nikoli jen prokazatelné DCA obchody. Prodeje se neodečítají. {missing} nákupů ve zvoleném roce nemá použitelnou částku; {evidence.unassignedOrUndatedCount} nepřiřazených nebo nedatovaných nákupů v rozsahu evidence nelze přiřadit. „—“ neznamená nulu. Rozdíl není doporučení ani potvrzení splnění při neúplné historii.</p>
   </>:<p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-[var(--muted)]">Vyber instrument, abys viděl jeho plán a evidenci nákupů.</p>}
   <p className="text-xs text-[var(--muted)]">Rozsah kalendáře zahrnuje načtené období, uložené fáze a zvolený víceletý horizont. Rozšíření kalendáře nestahuje další historii nákupů. Fáze jsou uloženy v tomto prohlížeči, odděleně od měsíční cílové alokace. Nezapočítávají se do ní automaticky.</p>
 </div>;
}
