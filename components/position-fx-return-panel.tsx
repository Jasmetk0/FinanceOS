import type {buildPositionFxReturn} from "@/lib/server/position-fx-return";
const percent=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2,signDisplay:"exceptZero"})+" %";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:4})+" Kč";
export function PositionFxReturnPanel({data}:{data:Awaited<ReturnType<typeof buildPositionFxReturn>>}){
 return <section className="space-y-3 rounded-xl border border-[var(--border)] p-3" data-position-fx-return>
   <h3 className="text-sm font-semibold">Cenový a měnový efekt instrumentu</h3>
   <p className="text-xs text-[var(--muted)]">Kotace {data.currency} · kurz {data.fxCurrency}/CZK · poslední dostupná denní cena před {data.asOf}. Období jsou odvozená od této ceny, nikoli od dnešního dne.</p>
   {data.reason?<p role="status" className="text-xs text-[var(--warning)]">{data.reason}</p>:<div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[790px] text-left"><thead><tr>{["Období / zdroj","Cenový efekt","Měnový efekt","Interakce","Výnos v CZK","Cena v CZK"].map(label=><th key={label} className={label==="Období / zdroj"?"":"text-right"}>{label}</th>)}</tr></thead><tbody>
     {data.rows.map(r=><tr key={r.period}><td><p className="font-semibold">{r.period==="MAX"?"Maximum (do 10 let)":r.period}</p><p className="text-[10px] text-[var(--muted)]">{r.start?.date??"—"} → {r.end?.date??"—"}</p>{r.start?<p className="text-[10px] text-[var(--muted)]">{r.start.source}</p>:null}{r.reason?<p className="text-[10px] text-[var(--warning)]">{r.reason}</p>:null}</td>
       {r.metrics?<>{[r.metrics.pricePct,r.metrics.fxPct,r.metrics.interactionPct,r.metrics.totalPct].map((v,i)=><td key={i} className="text-right tabular-nums">{percent(v)}</td>)}<td className="text-right tabular-nums">{money(r.metrics.startCzk)} → {money(r.metrics.endCzk)}</td></>:<td colSpan={5} className="text-right text-[var(--muted)]">Nedostupné</td>}
     </tr>)}
   </tbody></table></div>}
   <p className="text-xs leading-5 text-[var(--muted)]">Výnos v korunách = cenový výnos + měnový výnos + jejich součin. Používáme historické kurzy ČNB (poslední dostupný fixing nejvýše devět dní zpět), ne směnný kurz tvého obchodu. GBX je cena za kotovanou jednotku v pencích, tedy kurz GBP/100. Hraniční ceny musejí mít stejný zdroj; pevné období vyžaduje cenu do sedmi dní od požadovaného začátku. Jde o vývoj ceny instrumentu bez osobních nákupů, dividend, poplatků a daní; případné splity nebo změny metodiky zdroje nelze spolehlivě odhalit. Není to skutečný osobní P/L ani ekonomická měnová expozice podkladových aktiv.</p>
 </section>;
}
