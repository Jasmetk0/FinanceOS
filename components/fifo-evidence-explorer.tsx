"use client";
import {useEffect,useRef,useState} from "react";
import type {buildFifoEvidence} from "@/lib/shared/fifo-evidence";
type Result=ReturnType<typeof buildFifoEvidence>;
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const qty=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{maximumFractionDigits:10});
export function FifoEvidenceExplorer({years,asOf}:{years:number[];asOf:string}){
 const options=[...new Set([Number(asOf.slice(0,4)),...years.filter(y=>y>=1900&&y<=Number(asOf.slice(0,4)))])].sort((a,b)=>b-a);
 const [year,setYear]=useState(options[0]);
 return <section aria-label="FIFO evidence obchodů" className="space-y-3">
  <p className="text-xs leading-5 text-[var(--muted)]">Pracovní model FIFO pro akcie a ETF na brokerských účtech. Každý účet a přesné ID instrumentu se párují samostatně od nejstarších zaznamenaných nákupů. Nejde o potvrzenou daňovou metodu. Počáteční zůstatky, splity, úplnost importu a přesná metodika částek nejsou ověřeny.</p>
  <label className="block text-xs font-semibold">Rok prodejů
   <select aria-label="Rok prodejů" className="finance-field mt-1 block w-full max-w-sm" value={year} onChange={e=>setYear(Number(e.target.value))}>{options.map(y=><option key={y} value={y}>{y}</option>)}</select>
  </label>
  <YearEvidence key={year} year={year}/>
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
     const body=await response.json();if(body.year!==year||!Array.isArray(body.sales))throw Error("Invalid evidence");
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 const sale=result?.sales.find(s=>s.id===selected);
 return <div className="space-y-3">
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit FIFO evidenci":"Načíst FIFO evidenci"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Párování se nepodařilo načíst.</p>:null}
  {result?<><div className="grid gap-2 sm:grid-cols-4">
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
   {result.sales.length?<div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[850px] text-left">
    <thead><tr><th>Prodej</th><th>Množství</th><th>Evidovaná částka</th><th>Přiřazené nákupní částky</th><th>Rozdíl částek</th><th>Držení (kalendářní dny)</th><th>Stav</th></tr></thead>
    <tbody>{result.sales.slice(0,limit).map(s=><tr key={s.id} data-fifo-sale={s.id}>
     <td><button type="button" className="text-left font-semibold underline" aria-pressed={selected===s.id} onClick={()=>setSelected(v=>v===s.id?null:s.id)}>{s.date} · {s.symbol??"Bez instrumentu"}</button><p className="text-xs text-[var(--muted)]">{s.accountName} · {s.assetId??"?"}</p></td>
     <td>{qty(s.quantity)}</td><td>{money(s.recordedProceedsCzk)}</td><td>{money(s.matchedCostCzk)}</td><td>{money(s.differenceCzk)}</td><td>{s.minHoldingDays===null?"Nedoloženo":s.minHoldingDays===s.maxHoldingDays?String(s.minHoldingDays):s.minHoldingDays+"–"+s.maxHoldingDays}</td><td className="text-xs">{s.reason??"Modelově spárováno"}</td>
    </tr>)}</tbody>
   </table></div>:<p className="text-xs text-[var(--muted)]">V tomto roce nejsou v podporovaném rozsahu evidované prodeje.</p>}
   {result.sales.length>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+20)}>Zobrazit další prodeje</button>:null}
   {sale?<div aria-label="Detail FIFO lotů" className="space-y-2 rounded-lg border border-[var(--border)] p-3 text-xs">
    <p className="font-semibold">{sale.date} · {sale.symbol??"Bez instrumentu"} · {sale.id}</p>
    <p>{sale.matchCount} přiřazených nákupních lotů. {sale.reason??"Modelově spárováno."}</p>
    {sale.matches.map(m=><p key={m.buyId}>{m.date} · {qty(m.quantity)} ks · {money(m.recordedCostCzk)} · {m.holdingDays===null?"Délka nedoložena":m.holdingDays+" kalendářních dnů"} · {m.buyId}</p>)}
    {sale.matchCount>sale.matches.length?<p>Detail zobrazuje prvních 20 lotů, částka i rozsah držení vychází ze všech.</p>:null}
   </div>:null}
   <p className="text-xs leading-5 text-[var(--muted)]">Délka držení je rozdíl uložených kalendářních dat, nikoli právní posouzení časového testu. Pouze podepsané evidované částky (nákup záporný, prodej kladný), poměrně podle množství. Poplatky nejsou samostatně přičítány ani odečítány. Údaje mohou zahrnovat čistou nebo jinak vypočtenou částku; nejedná se o daňový základ. Kryptoměny a jiné třídy nejsou součástí tohoto přehledu.</p>
  </>:null}
 </div>;
}
