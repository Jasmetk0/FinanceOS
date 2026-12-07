"use client";
import {FINANCIAL_VIEW_ROWS,parseFinancialView,type FinancialView} from "@/lib/shared/ai-financial-view";
import type {LocalFinding} from "@/lib/shared/local-analysis";
const format=(v:number,unit:string)=>v.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+(unit==="CZK"?" Kč":" %");
export function AiFinancialResult({view,evidence}:{view:FinancialView;evidence:readonly LocalFinding[]}){
 const data=parseFinancialView(view,view.topic,evidence);if(!data)return null;
 const rows=FINANCIAL_VIEW_ROWS[data.topic];
 const maximum=Math.max(1,...rows.filter(r=>r[3]==="CZK").map(r=>Math.abs(data.values[r[0]]??0)));
 return <section data-ai-financial-result aria-label="Finanční podklady FinanceOS" className="min-w-0 space-y-3 rounded-xl border border-[var(--border)] p-3">
   <h4 className="text-sm font-semibold">Finanční podklady FinanceOS</h4>
   <p className="text-xs text-[var(--muted)]">Historický snímek evidovaných souhrnů při přípravě odpovědi. Nejde o nové ocenění ani ověřenou úplnost. Podrobné období a omezení jsou v podkladech odpovědi.</p>
   <div className="space-y-3">{rows.map(([key,label,id,unit])=>{
     const value=data.values[key],status=evidence.find(e=>e.id===id)?.status;
     return <div key={key} className="space-y-1">
       <div className="flex flex-wrap justify-between gap-2 text-xs"><span>{label}{status==="attention"?" · neúplné podklady":""}</span><strong className="tabular-nums">{value===null?"Nedoloženo":format(value,unit)}</strong></div>
       {value!==null&&unit==="CZK"?<div aria-hidden="true" className="relative h-2 rounded bg-[var(--panel-strong)]">
         <div className="absolute inset-y-0 w-px bg-current opacity-30" style={{left:"50%"}}/>
         <div className="absolute h-full rounded" style={{left:(value<0?50-Math.abs(value)/maximum*50:50)+"%",width:Math.abs(value)/maximum*50+"%",background:value<0?"#dc6670":"#3182ce"}}/>
       </div>:null}
     </div>;
   })}</div>
   <p className="text-xs text-[var(--muted)]">Pruhy zobrazují podepsané částky se společnou nulou uprostřed, nikoli podíly portfolia. Chybějící částka není nula. Procenta mají samostatnou jednotku.</p>
   {data.topic==="income"?<p className="text-xs text-[var(--muted)]">Samostatné YTD součty; rozdílné pokrytí nemusí umožnit meziroční porovnání. Daň není automaticky odečtena od příjmu.</p>:null}
 </section>;
}
