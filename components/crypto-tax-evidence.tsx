"use client";
import {ScrollableAnalysisTable} from "@/components/scrollable-analysis-table";
import {useEffect,useRef,useState} from "react";
import type {readCryptoEvidence} from "@/lib/server/crypto-tax-evidence";
type Result=ReturnType<typeof readCryptoEvidence>;
const money=(n:number|null)=>n===null?"Nedoloženo":n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const units=(n:number|null)=>n===null?"Nedoloženo":String(n);
export function CryptoTaxEvidence({year}:{year:number}){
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
     const response=await fetch("/api/reports/crypto-tax-evidence?year="+year,{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw Error("Unavailable");
     const body=await response.json();if(body.year!==year||!Array.isArray(body.sales)||!Array.isArray(body.movementDetails)||!Number.isInteger(body.unassignedDateCount)||body.unassignedDateCount<0||!Number.isInteger(body.unassignedSaleCount)||body.unassignedSaleCount<0||body.unassignedSaleCount>body.unassignedDateCount)throw Error("Invalid evidence");
     if(!controller.signal.aborted){setResult(body);setStatus("ready");}
   }catch{if(!controller.signal.aborted)setStatus("error");}
 }
 const sale=result?.sales.find(s=>s.id===selected);
 return <section aria-label="Kryptoměnové daňové podklady" className="space-y-3 rounded-lg border border-[var(--border)] p-3">
  <h3 className="font-semibold">Kryptoměnové daňové podklady</h3>
  <p className="text-xs leading-5 text-[var(--muted)]">Samostatná pracovní evidence. FIFO pouze pro doložené nákupy a prodeje Kraken proti podporované fiat měně, s explicitním obchodním párem, množstvím, částkou a nulovou evidovanou marží. Nejasný obchod blokuje párování účtu; převody, odměny a jiné změny množství blokují příslušný instrument. Nepřenášíme pořizovací cenu mezi peněženkami.</p>
  <button type="button" className="finance-action" disabled={status==="loading"} onClick={()=>void load()}>{status==="loading"?"Načítám…":result?"Obnovit kryptoměnovou evidenci":"Načíst kryptoměnovou evidenci"}</button>
  {status==="error"?<p role="alert" className="text-xs text-[var(--warning)]">Evidence se nepodařila načíst.</p>:null}
  {result?<>{result.unassignedDateCount>0?<p role="status" data-crypto-tax-unassigned-dates={result.unassignedDateCount} className="rounded-lg border border-[var(--warning)]/30 p-3 text-xs leading-5 text-[var(--warning)]">{result.unassignedDateCount} pohybů včetně {result.unassignedSaleCount} prodejů nemá platné datum. Nelze určit jejich rok. Nejsou součástí ročních počtů ani částek; mohou blokovat párování dotčeného instrumentu či účtu.</p>:null}<div className="grid gap-2 sm:grid-cols-3">
   {([
    ["sales","Evidované prodeje",result.saleCount],["matched","Spárované s částkami",result.matchedCount],["missing","Spárované bez částek",result.missingAmountCount],["blocked","Zablokované prodeje",result.blockedCount],["transfers","Převody / vklady / výběry",result.transferCount],["other","Ostatní změny",result.otherCount],
   ] as const).map(([id,label,value])=><div key={id} className="rounded-lg bg-[var(--panel-soft)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p data-crypto-tax-count={id} className="font-semibold tabular-nums">{value}</p></div>)}
   </div>
   <p className="text-xs text-[var(--warning)]">{result.unsupportedTradeCount} nepodporovaných obchodů v roce; {result.blockedAccountCount} účtů s nejasným obchodem v historii do {result.asOf}.</p>
   <p className="text-sm">Rozdíl evidovaných částek pouze u modelově spárovaných prodejů: <strong data-crypto-tax-net="">{money(result.annual.netDifferenceCzk)}</strong>. Bez samostatné korekce poplatků.</p>
   {result.sales.length?<ScrollableAnalysisTable label="Tabulka kryptoměnových prodejů"><table className="finance-data-table w-full min-w-[740px] text-left"><thead><tr><th>Prodej</th><th>Množství</th><th>Částka Kč</th><th>Nákupní částky</th><th>Rozdíl</th><th>Stav</th></tr></thead><tbody>
    {result.sales.slice(0,limit).map(s=><tr key={s.id} data-crypto-sale={s.id}><td><button type="button" className="font-semibold underline" aria-pressed={selected===s.id} onClick={()=>setSelected(v=>v===s.id?null:s.id)}>{s.date} · {s.symbol??"?"}</button><p className="text-xs text-[var(--muted)]">{s.accountName}</p></td><td>{units(s.quantity)}</td><td>{money(s.recordedProceedsCzk)}</td><td>{money(s.matchedCostCzk)}</td><td>{money(s.differenceCzk)}</td><td>{s.reason??"Modelově spárováno"}</td></tr>)}
   </tbody></table></ScrollableAnalysisTable>:<p className="text-xs text-[var(--muted)]">V evidenci tohoto roku nejsou prodeje v podporovaném rozsahu.</p>}
   {sale?<div className="rounded-lg border border-[var(--border)] p-3 text-xs"><p>{sale.matchCount} lotů · {sale.reason??"Modelově spárováno"}</p>{sale.matches.map(m=><p key={m.buyId}>{m.date} · {units(m.quantity)} · {money(m.recordedCostCzk)} · {m.holdingDays??"?"} dnů</p>)}{sale.matchCount>sale.matches.length?<p>Zobrazeno prvních 20 lotů.</p>:null}</div>:null}
   <h4 className="font-semibold">Převody a ostatní pohyby (nepočítány jako prodeje)</h4>
   {result.movementDetails.slice(0,limit).map(m=><p key={m.id} data-crypto-movement={m.id} className="text-xs">{m.date} · {m.symbol??"?"} · {m.accountName} · {m.kind} · {units(m.quantity)} · {m.category??"Bez kategorie"} / {m.flowScope??"Neurčeno"}</p>)}
   {Math.max(result.sales.length,result.movementDetails.length)>limit?<button type="button" className="finance-action" onClick={()=>setLimit(n=>n+20)}>Zobrazit další kryptoměnové záznamy</button>:null}
   {result.truncated||result.movementTruncated?<p className="text-xs text-[var(--muted)]">Detail omezen na 100 prodejů a 100 ostatních pohybů; počty zahrnují všechny.</p>:null}
   <p className="text-xs leading-5 text-[var(--warning)]">Nejde o daňový základ. Směny krypto/krypto, poplatky v kryptu, vlastnictví peněženek, návaznost lotů a úplnost importu nejsou ověřeny. Nepočítáme žádný časový ani hodnotový test, ani nepřebíráme pravidla cenných papírů. Pohyb nezařazený mezi prodeje není automaticky osvobozený.</p>
  </>:null}
 </section>;
}
