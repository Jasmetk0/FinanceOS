"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useEffect,useRef,useState} from "react";
import {CryptoTaxEvidence} from "@/components/crypto-tax-evidence";
import {DistributionTaxEvidence} from "@/components/distribution-tax-evidence";
import {GrossSaleEvidence} from "@/components/gross-sale-evidence";
import {securitiesRuleReference,type AnniversaryPosition} from "@/lib/shared/securities-rule-reference";
import type {buildFifoEvidence} from "@/lib/shared/fifo-evidence";
type Result=ReturnType<typeof buildFifoEvidence>;
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const anniversaryLabels:Record<AnniversaryPosition,string>={before:"Před výročím",boundary:"Hraniční datum – ověřit",after:"Po výročí",unknown:"Nedoloženo"};
const qty=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:10});
export function FifoEvidenceExplorer({years,asOf}:{years:number[];asOf:string}){
 const options=[...new Set([Number(asOf.slice(0,4)),...years.filter(y=>y>=1900&&y<=Number(asOf.slice(0,4)))])].sort((a,b)=>b-a);
 const [year,setYear]=useState(options[0]);
 const reference=securitiesRuleReference(year);
 return <section aria-label="FIFO evidence obchodů" className="space-y-3">
  <p className="text-xs leading-5 text-[var(--muted)]">Pracovní model FIFO pro akcie a ETF na brokerských účtech. Každý účet a přesné ID instrumentu se párují samostatně od nejstarších zaznamenaných nákupů. Nejde o potvrzenou daňovou metodu. Počáteční zůstatky, splity, úplnost importu a přesná metodika částek nejsou ověřeny.</p>
  <label className="block text-xs font-semibold">Rok prodejů
   <select aria-label="Rok prodejů" className="finance-field mt-1 block w-full max-w-sm" value={year} onChange={e=>setYear(Number(e.target.value))}>{options.map(y=><option key={y} value={y}>{y}</option>)}</select>
  </label>
  <div data-securities-reference={year} className="space-y-2 rounded-lg border border-[var(--border)] p-3 text-xs leading-5">
   <h3 className="font-semibold">Orientační legislativní reference · {year}</h3>
   {reference?<><p>Obecná hranice ročních příjmů z převodu cenných papírů: <strong>{money(reference.annualProceedsLimitCzk)}</strong>. Běžná doba držení musí přesáhnout {reference.holdingYears} roky.</p>
    <p>{reference.timeTestCapCzk===null?"Od roku 2026 zrušen limit 40 mil. Kč pro osvobození při splnění časového testu cenných papírů.":"V roce 2025 platil společný limit 40 mil. Kč pro vybrané příjmy osvobozené časovým testem."} Jiné třídy a zvláštní případy mají vlastní pravidla.</p>
    <p><a className="underline" href={reference.lawUrl} target="_blank" rel="noreferrer">Zákon č. 586/1992 Sb., § 4</a>{" · "}<a className="underline" href={reference.explanationUrl} target="_blank" rel="noreferrer">Finanční správa, změny od roku 2026</a></p>
    <p className="text-[var(--warning)]">Pouze obecná reference, ne automatické posouzení. Chybí ověření právní povahy instrumentu, skutečných dat nabytí a převodu, celkových hrubých příjmů poplatníka, výjimek a přechodných ustanovení. Evidované částky z brokerů nemusí být hrubé příjmy. Hranici 100 000 Kč ani limit 40 mil. Kč aplikace automaticky nevyhodnocuje.</p>
   </>:<p className="text-[var(--muted)]">Pro tento rok nemáme ověřený legislativní profil. Používáme jen účetní evidenci bez výkladu daňových pravidel.</p>}
  </div>
  <nav aria-label="Rychlé sekce daňových podkladů" className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--border)] p-2">
   {[["tax-export","Export JSON"],["tax-fifo","FIFO loty"],["tax-gross","Hrubé prodeje"],["tax-distribution","Distribuce a daně"],["tax-crypto","Kryptoměny"]].map(([id,label])=><a key={id} href={"#"+id} className="rounded-lg px-3 py-2 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--accent)]/[.09] hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]">{label}</a>)}
  </nav>
  <div id="tax-export" className="space-y-2 scroll-mt-24 lg:scroll-mt-44 rounded-lg border border-[var(--border)] p-3">
   <h3 className="font-semibold">Export daňových podkladů</h3>
   <p className="text-xs leading-5 text-[var(--muted)]">JSON balíček pro zvolený rok: všechny záznamy v rozsahu čtyř modelů včetně všech přiřazených lotů a diagnostiky. Bez limitů tabulek, bez původních raw dat a přístupových údajů. Obsahuje citlivé finanční údaje a není hotovým daňovým přiznáním.</p>
   <a className="finance-action" href={"/api/export/tax-evidence?year="+year} download data-tax-evidence-export="">Exportovat daňové podklady (JSON) ↓</a>
  </div>
  <div id="tax-fifo" className="scroll-mt-24 lg:scroll-mt-44"><YearEvidence key={year} year={year}/></div>
  <div id="tax-gross" className="scroll-mt-24 lg:scroll-mt-44"><GrossSaleEvidence key={"gross:"+year} year={year}/></div>
  <div id="tax-distribution" className="scroll-mt-24 lg:scroll-mt-44"><DistributionTaxEvidence key={"distribution:"+year} year={year}/></div>
  <div id="tax-crypto" className="scroll-mt-24 lg:scroll-mt-44"><CryptoTaxEvidence key={"crypto:"+year} year={year}/></div>
 </section>;
}
function YearEvidence({year}:{year:number}){
 const [result,setResult]=useState<Result|null>(null);
 const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [selected,setSelected]=useState<string|null>(null);
 const [limit,setLimit]=useState(20);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function load(){
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   setStatus("loading");setResult(null);setSelected(null);setLimit(20);
   try{
     const response=await fetch("/api/reports/fifo-evidence?year="+year,{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=await response.json();if(body.year!==year||!Array.isArray(body.sales)||!Number.isInteger(body.unassignedDateCount)||body.unassignedDateCount<0||!Number.isInteger(body.unassignedSaleCount)||body.unassignedSaleCount<0||body.unassignedSaleCount>body.unassignedDateCount)throw Error("Invalid evidence");
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 const sale=result?.sales.find(s=>s.id===selected);
 return <div className="space-y-3">
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit FIFO evidenci":"Načíst FIFO evidenci"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Párování se nepodařilo načíst.</p>:null}
  {result?<>{result.unassignedDateCount>0?<p role="status" data-fifo-unassigned-dates={result.unassignedDateCount} className="rounded-lg border border-[var(--warning)]/30 p-3 text-xs leading-5 text-[var(--warning)]">{result.unassignedDateCount} relevantních pohybů včetně {result.unassignedSaleCount} prodejů nemá platné datum. Nelze určit jejich rok; nejsou součástí ročních součtů prodejů. Mohou zablokovat párování dotčeného instrumentu nebo účtu.</p>:null}<div className="grid gap-2 sm:grid-cols-4">
   {[
     ["Prodeje v rozsahu",result.saleCount],["Spárované s částkami",result.matchedCount],["Spárované bez částek",result.missingAmountCount],["Zablokované",result.blockedCount],
   ].map(([label,count])=><div key={label} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{count}</p></div>)}
   </div>
   <div aria-label="Roční souhrn FIFO evidence" className="space-y-3 rounded-lg border border-[var(--border)] p-3">
    <h3 className="font-semibold">Roční souhrn evidovaných částek</h3>
    <p className="text-xs leading-5 text-[var(--muted)]">Známé částky všech prodejů v podporovaném rozsahu: <strong data-fifo-annual="proceeds">{money(result.annual.knownSaleProceedsCzk)}</strong> · {result.annual.knownSaleProceedsCount} s použitelnou částkou, {result.annual.missingSaleProceedsCount} bez ní. Nejde o zákonný hodnotový test.</p>
    <p className="text-xs text-[var(--warning)]">Následující součty zahrnují pouze {result.matchedCount} z {result.saleCount} modelově spárovaných prodejů s oběma částkami, nikoli celý realizovaný nebo zdanitelný zisk.</p>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
     {([
       ["matched-proceeds","Prodejní částky spárovaných",result.annual.matchedProceedsCzk],
       ["matched-costs","Přiřazené nákupní částky",result.annual.matchedCostsCzk],
       ["positive","Kladné rozdíly",result.annual.positiveDifferencesCzk],
       ["negative","Záporné rozdíly",result.annual.negativeDifferencesCzk],
       ["net","Čistý rozdíl spárovaných",result.annual.netDifferenceCzk],
     ] as const).map(([id,label,value])=><div key={id} className="rounded-lg bg-[var(--panel-soft)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p data-fifo-annual={id} className="mt-1 font-semibold tabular-nums">{money(value)}</p></div>)}
    </div>
    <p className="text-xs text-[var(--muted)]">Součty pokrývají všechny příslušné záznamy, včetně těch mimo zobrazený detail.</p>
   </div>
   <p role="status" className="text-xs text-[var(--muted)]">Evidence do {result.asOf}. {result.truncated?"Detail omezen na 100 nejnovějších prodejů; počty zahrnují všechny prodeje v rozsahu. ":""}Nepočítáme celkový zdanitelný zisk.</p>
   {result.sales.length?<ScrollableAnalysisTable label="Tabulka FIFO prodejů"><table className="finance-data-table w-full min-w-[850px] text-left">
    <thead><tr><th>Prodej</th><th>Množství</th><th>Evidovaná částka</th><th>Přiřazené nákupní částky</th><th>Rozdíl částek</th><th>Držení (kalendářní dny)</th><th>Stav</th></tr></thead>
    <tbody>{result.sales.slice(0,limit).map(s=><tr key={s.id} data-fifo-sale={s.id}>
     <td><button type="button" className="text-left font-semibold underline" aria-pressed={selected===s.id} onClick={()=>setSelected(v=>v===s.id?null:s.id)}>{s.date} · {s.symbol??"Bez instrumentu"}</button><p className="text-xs text-[var(--muted)]">{s.accountName} · {s.assetId??"?"}</p></td>
     <td>{qty(s.quantity)}</td><td>{money(s.recordedProceedsCzk)}</td><td>{money(s.matchedCostCzk)}</td><td>{money(s.differenceCzk)}</td><td>{s.minHoldingDays===null?"Nedoloženo":s.minHoldingDays===s.maxHoldingDays?String(s.minHoldingDays):s.minHoldingDays+"–"+s.maxHoldingDays}</td><td className="text-xs">{s.reason??"Modelově spárováno"}</td>
    </tr>)}</tbody>
   </table></ScrollableAnalysisTable>:<p className="text-xs text-[var(--muted)]">V tomto roce nejsou v podporovaném rozsahu evidované prodeje.</p>}
   {result.sales.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+20)}>Zobrazit další prodeje</button>:null}
   {sale?<div aria-label="Detail FIFO lotů" className="space-y-2 rounded-lg border border-[var(--border)] p-3 text-xs">
    <p className="font-semibold">{sale.date} · {sale.symbol??"Bez instrumentu"} · {sale.id}</p>
    <p>{sale.matchCount} přiřazených nákupních lotů. {sale.reason??"Modelově spárováno."}</p>
    {securitiesRuleReference(year)&&sale.matchCount>0?<p data-fifo-anniversary="">Všechny přiřazené loty podle evidovaných dat: {(["before","boundary","after","unknown"] as const).map(key=>anniversaryLabels[key]+": "+sale.anniversaryCounts[key]).join(" · ")}. Nikoli závěr o osvobození.</p>:null}
    {sale.matches.map(m=><p key={m.buyId}>{m.date} · {qty(m.quantity)} ks · {money(m.recordedCostCzk)} · {m.holdingDays===null?"Délka nedoložena":m.holdingDays+" kalendářních dnů"} · {m.buyId}{securitiesRuleReference(year)?" · "+anniversaryLabels[m.anniversary]:""}</p>)}
    {sale.matchCount>sale.matches.length?<p>Detail zobrazuje prvních 20 lotů, částka i rozsah držení vychází ze všech.</p>:null}
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Délka držení je rozdíl uložených kalendářních dat, nikoli právní posouzení časového testu. Pouze podepsané evidované částky (nákup záporný, prodej kladný), poměrně podle množství. Poplatky nejsou samostatně přičítány ani odečítány. Údaje mohou zahrnovat čistou nebo jinak vypočtenou částku; nejedná se o daňový základ. Kryptoměny a jiné třídy nejsou součástí tohoto přehledu.</p>
  </>:null}
 </div>;
}
