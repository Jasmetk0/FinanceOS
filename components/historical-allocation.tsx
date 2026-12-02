"use client";
import {useMemo,useState} from "react";
import {buildHistoricalAllocation,type HistoricalAllocationInput} from "@/lib/shared/historical-allocation";
const LABELS:Record<string,string>={stock:"Akcie",etf:"ETF",crypto:"Kryptoměny"};
const COLORS=["#74b3ff","#80e2ba","#b9a0ff","#f5ba69","#ef8395","#4dced5","#d9d16e","#a9c8ef","#cf9ae1"];
const money=(n:number)=>n.toLocaleString("cs-CZ",{style:"currency",currency:"CZK",maximumFractionDigits:2});
const percent=(n:number)=>n.toLocaleString("cs-CZ",{style:"percent",maximumFractionDigits:2});
export function HistoricalAllocation({rows,date}:{rows:readonly HistoricalAllocationInput[];date:string}){
 const allocation=useMemo(()=>buildHistoricalAllocation(rows),[rows]);
 const [mode,setMode]=useState<"classes"|"positions">("classes");
 const [selected,setSelected]=useState<string|null>(null);
 if(!allocation)return <p data-historical-allocation-empty="" className="rounded-xl border border-[var(--border)] p-3 text-xs text-[var(--muted)]">Pro graf oceněné části není k dispozici použitelný kladný základ. Váhy nezobrazujeme.</p>;
 const slices=allocation[mode];
 const highlighted=slices.find(row=>row.id===selected);
 return <section aria-label="Historická alokace oceněné části" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
  <h3 className="font-semibold">Historická alokace oceněné části</h3>
  <p className="text-xs leading-5 text-[var(--warning)]">Pouze orientační ocenění čistých evidovaných obchodů k {date}. Nejde o váhy celého portfolia ani potvrzené držby. Neoceněné instrumenty a hotovost nejsou ve jmenovateli.</p>
  <p className="text-xs text-[var(--muted)]" data-historical-allocation-coverage="">{allocation.valuedCount} z {allocation.evidenceCount} instrumentů s evidencí oceněno; {allocation.excludedCount} mimo výpočet. Jde o počet instrumentů, nikoli procento pokrytí hodnoty.</p>
  <div role="group" aria-label="Typ historické alokace" className="flex flex-wrap gap-2">
   {(["classes","positions"] as const).map(value=><button type="button" key={value} aria-pressed={mode===value} className="finance-action aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent)]" onClick={()=>{setMode(value);setSelected(null);}}>{value==="classes"?"Třídy aktiv":"Instrumenty"}</button>)}
  </div>
  <div className="grid items-center gap-4 md:grid-cols-[minmax(0,230px)_minmax(0,1fr)]">
   <div className="relative mx-auto w-full max-w-[230px]">
    <svg role="img" aria-label="Rozložení pouze oceněné části historické evidence" viewBox="0 0 220 220" className="w-full">
     <circle cx="110" cy="110" r="85" fill="none" stroke="var(--chart-ring-track)" strokeWidth="28"/>
     {slices.map((row,i)=>{
       const start=slices.slice(0,i).reduce((sum,item)=>sum+item.share,0);
       return <circle key={row.id} data-historical-allocation-slice={row.id} cx="110" cy="110" r="85" pathLength="100" fill="none" stroke={COLORS[i%COLORS.length]} strokeWidth="28" strokeDasharray={Math.min(100,row.share*100)+" 100"} strokeDashoffset={-start*100} transform="rotate(-90 110 110)" opacity={highlighted&&highlighted.id!==row.id?0.3:1}><title>{(LABELS[row.label]??row.label)+": "+money(row.valueCzk)+" · "+percent(row.share)}</title></circle>;
     })}
    </svg>
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
     <p className="text-[10px] text-[var(--muted)]">{highlighted?LABELS[highlighted.label]??highlighted.label:"Součet oceněné části"}</p>
     <p data-historical-allocation-total="" className="max-w-full break-words text-sm font-semibold tabular-nums">{money(highlighted?.valueCzk??allocation.totalCzk)}</p>
    </div>
   </div>
   <div className="min-w-0 space-y-1">
    {slices.map((row,i)=><button type="button" key={row.id} aria-pressed={selected===row.id} onClick={()=>setSelected(previous=>previous===row.id?null:row.id)} className="flex w-full items-center gap-2 rounded-lg border border-transparent p-2 text-left hover:bg-white/[.04] aria-pressed:border-[var(--accent)]">
     <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm" style={{background:COLORS[i%COLORS.length]}}/>
     <span className="min-w-0 flex-1 break-words text-xs">{LABELS[row.label]??row.label}{row.count>1?" ("+row.count+")":""}</span><span className="text-right text-xs tabular-nums">{money(row.valueCzk)}<br/>{percent(row.share)}</span>
    </button>)}
   </div>
  </div>
 </section>;
}
