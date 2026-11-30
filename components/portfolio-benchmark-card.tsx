import type {buildPortfolioBenchmarks} from "@/lib/server/portfolio-benchmark";
import {PortfolioBenchmarkChart} from "@/components/portfolio-benchmark-chart";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
export function PortfolioBenchmarkCard({comparison}:{comparison:Awaited<ReturnType<typeof buildPortfolioBenchmarks>>}){
 return <section className="finance-surface space-y-3 p-4 sm:p-5" data-portfolio-benchmark>
   <h2 className="text-base font-semibold">Portfolio vs. indexy se stejnými peněžními toky</h2>
   <p className="text-xs leading-5 text-[var(--muted)]">Model od společného doloženého ocenění ve zvoleném období. Požadovaný začátek {comparison.requestedStart}; konec nejpozději před {comparison.asOf}. Maximum je omezeno na 10 let historie indexů a dostupná ocenění. Stejná výchozí hodnota, evidované externí vklady, výběry a odměny, denní indexové body přepočtené kurzem ČNB. Interní přesuny nejsou vklady. Výpočet nepředstavuje alternativní historii od založení účtu.</p>
   {comparison.reason?<p role="status" className="rounded-xl border border-[var(--warning)]/25 p-3 text-xs text-[var(--warning)]">{comparison.reason}</p>:<>
     <p className="text-xs text-[var(--muted)]">{comparison.results[0]?.start} – {comparison.results[0]?.end} · {comparison.commonCount} společných doložených dnů · počáteční hodnota {money(comparison.results[0]?.initialCzk??0)} · čisté evidované externí toky včetně odměn {money(comparison.results[0]?.netFlowsCzk??0)}</p>
     <PortfolioBenchmarkChart actual={comparison.actualPoints} benchmarks={comparison.results.map(row=>({id:row.id,name:row.name,points:row.points}))}/>
     <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
       <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">Skutečná konečná hodnota dle evidence</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(comparison.results[0]?.actualCzk??0)}</p></div>
       {comparison.results.map(row=><div key={row.id} className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs font-semibold">{row.name} · {row.basis==="price"?"bez dividend":"performance"}</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(row.benchmarkCzk)}</p><p className="mt-1 text-xs text-[var(--muted)]">Portfolio minus model: {money(row.differenceCzk)}</p><p className="text-xs text-[var(--muted)]">{row.daysMoved} dnů toků přesunuto na další dostupný závěr</p>{row.warning?<p className="text-xs text-[var(--warning)]">{row.warning}</p>:null}</div>)}
     </div>
   </>}
   <p className="text-xs leading-5 text-[var(--muted)]">Jde o hypotetický model, ne investovatelný produkt. Nákupy/výběry se provádějí za nejbližší následující dostupnou denní hodnotu, při společném dni za jeho závěr. Počáteční den je již zahrnut v počátečním ocenění. Kurz ČNB nemusí odpovídat okamžiku závěru trhu. Cenové indexy nezahrnují dividendy, model neobsahuje poplatky ani daně. Chybějící neimportované transakce nelze odhalit; výsledky nejsou důkazem nadvýkonnosti ani zárukou úplnosti.</p>
 </section>;
}
