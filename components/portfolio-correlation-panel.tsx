"use client";
import {useMemo,useState} from "react";
import type {calculateDietzReport} from "@/lib/shared/portfolio-dietz";
import type {RelativeBenchmark} from "@/lib/shared/portfolio-relative-risk";
import {portfolioCorrelationMatrix} from "@/lib/shared/portfolio-correlation";
const fmt=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2});
export function PortfolioCorrelationPanel({report,benchmarks}:{report:ReturnType<typeof calculateDietzReport>;benchmarks:RelativeBenchmark[]}){
 const data=useMemo(()=>{
   try{return {matrix:portfolioCorrelationMatrix(report,benchmarks),error:null};}
   catch(e){return {matrix:null,error:e instanceof Error?e.message:String(e)};}
 },[report,benchmarks]);
 const [selected,setSelected]=useState<[string,string]|null>(null);
 const m=data.matrix;
 const i=m&&selected?m.series.findIndex(s=>s.id===selected[0]):-1;
 const j=m&&selected?m.series.findIndex(s=>s.id===selected[1]):-1;
 return <section className="space-y-3 border-t border-[var(--border)] pt-3" data-portfolio-correlation>
   <h4 className="text-sm font-semibold">Korelační matice portfolia a benchmarků v Kč</h4>
   {!m?<p role="status" className="text-xs text-[var(--warning)]">{data.error??report.linkedReason??"Nedostatek údajů."}</p>:<>
     <p className="text-xs text-[var(--muted)]">{m.count} společných sedmidenních intervalů · {m.start??"—"} až {m.end??"—"} · {m.skippedGaps} přeskočených mezer mezi společnými pátky.</p>
     {m.reason?<p role="status" className="text-xs text-[var(--warning)]">{m.reason}</p>:null}
     <div className="finance-scrollbar overflow-x-auto rounded-lg border border-[var(--border)]">
       <table className="finance-data-table w-full min-w-[560px] text-left"><caption className="sr-only">Pearsonovy korelace týdenních výnosů</caption><thead><tr><th scope="col">Řada</th>{m.series.map(s=><th key={s.id} scope="col" className="text-center">{s.name}</th>)}</tr></thead>
       <tbody>{m.series.map((s,row)=><tr key={s.id}><th scope="row">{s.name}<span className="block text-[10px] font-normal text-[var(--muted)]">{s.basis==="dietz"?"odhad TWR":s.basis==="price"?"bez dividend":"performance"}</span></th>
         {m.cells[row].map((v,col)=><td key={m.series[col].id} className="text-center"><button type="button" className="w-full rounded-md px-2 py-2 text-xs font-medium tabular-nums" aria-pressed={i===row&&j===col} aria-label={s.name+" a "+m.series[col].name+": "+fmt(v)} onClick={()=>setSelected([s.id,m.series[col].id])} style={{backgroundColor:v===null?"transparent":v>=0?"rgba(72,216,172,"+(.05+Math.abs(v)*.32)+")":"rgba(240,143,184,"+(.05+Math.abs(v)*.32)+")",outline:i===row&&j===col?"2px solid currentColor":undefined}}>{fmt(v)}</button></td>)}
       </tr>)}</tbody></table>
     </div>
     {i>=0&&j>=0?<p className="rounded-lg border border-[var(--border)] p-2 text-xs" aria-live="polite">{m.series[i].name} ↔ {m.series[j].name}: <strong>{fmt(m.cells[i][j])}</strong> · {m.cells[i][j]===null?"Nedostupná korelace.":m.cells[i][j]!>0?"Kladná souvislost výnosů.":m.cells[i][j]!<0?"Záporná souvislost výnosů.":"Nulová lineární souvislost."}</p>:null}
   </>}
   <p className="text-xs leading-5 text-[var(--muted)]">Pearsonova korelace výnosů od −1 do +1. Všechny buňky mají stejný vzorek: jen přesně sedmidenní intervaly mezi doloženými společnými pátky. Při svátku nebo chybějícím ocenění se interval přeskočí, nikoli doplní. Na rozdíl od ostatních relativních metrik nemusí být vzorek souvislý. Požadujeme nejméně 26 intervalů; konstantní řady nemají definovanou korelaci ani samy se sebou. Nejde o korelaci jednotlivých podkladových akcií, předpověď ani důkaz diverzifikace v budoucnu.</p>
 </section>;
}
