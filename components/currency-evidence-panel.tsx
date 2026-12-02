"use client";
import {useMemo,useState} from "react";
import {summarizeCurrencyEvidence,UNKNOWN_CURRENCY} from "@/lib/shared/currency-evidence";
import type {readCurrencyEvidence} from "@/lib/server/currency-evidence";
const money=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const colors=["#48d8ac","#92aeff","#ffc276","#f08fb8","#b8a0f4","#67c4e3","#ddaa7a","#b5c5a1"];
type Data=ReturnType<typeof readCurrencyEvidence>;
export function CurrencyEvidencePanel({data}:{data:Data}){
 const [provider,setProvider]=useState(""),[assetClass,setAssetClass]=useState(""),[masked,setMasked]=useState(false),[expanded,setExpanded]=useState(false);
 const providers=useMemo(()=>[...new Set(data.rows.map(r=>r.provider))].sort(),[data.rows]);
 const classes=useMemo(()=>[...new Set(data.rows.map(r=>r.assetClass))].sort(),[data.rows]);
 const d=useMemo(()=>summarizeCurrencyEvidence(data.rows.filter(r=>(!provider||r.provider===provider)&&(!assetClass||r.assetClass===assetClass))),[data.rows,provider,assetClass]);
 const fmt=(n:number)=>masked?"••••":money(n);
 const weight=(n:number)=>masked?"••••":pct(n);
 return <div className="space-y-4" data-currency-evidence>
   <div className="flex flex-wrap gap-2">
     <label className="text-xs">Platforma<select aria-label="Platforma měnového přehledu" className="finance-field mt-1 block h-9" value={provider} onChange={e=>setProvider(e.target.value)}><option value="">Všechny</option>{providers.map(p=><option key={p}>{p}</option>)}</select></label>
     <label className="text-xs">Třída aktiv<select aria-label="Třída aktiv měnového přehledu" className="finance-field mt-1 block h-9" value={assetClass} onChange={e=>setAssetClass(e.target.value)}><option value="">Všechny</option>{classes.map(c=><option key={c}>{c}</option>)}</select></label>
     <button type="button" className="finance-action self-end" aria-pressed={masked} onClick={()=>setMasked(v=>!v)}>{masked?"Zobrazit hodnoty":"Skrýt hodnoty"}</button>
   </div>
   <div className="grid gap-2 sm:grid-cols-3">
     {([["Kladná hodnota ve výběru",d.totalCzk],["Neurčená měna instrumentu",d.unknownInstrumentCzk],["Neurčená měna ocenění",d.unknownValuationCzk]] as const).map(([label,v])=><div key={label} className="finance-surface p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{fmt(v)}</p></div>)}
   </div>
   <p className="text-xs text-[var(--muted)]">{d.holdingCount} kladně oceněných pozic ve výběru. V celém investičním rozsahu mimo tento základ: {data.excludedCount} nekladných nebo neplatných hodnot ({data.zeroCount} nulových), doložené záporné hodnoty {fmt(data.negativeCzk)}.</p>
   <div className="grid gap-3 xl:grid-cols-2">
     {([{title:"Evidovaná měna instrumentu",desc:"Pole assets.currency; podle poskytovatele může jít o kotaci nebo vykazovací měnu.",rows:d.instrument},{title:"Měna ocenění pozice",desc:"Pole holdings.currency; měna, v níž poskytovatel vyjadřuje hodnotu pozice.",rows:d.valuation}]).map(group=><section key={group.title} className="finance-surface space-y-3 p-4">
       <h2 className="text-base font-semibold">{group.title}</h2><p className="text-xs text-[var(--muted)]">{group.desc}</p>
       {!masked&&group.rows.length?<div className="flex h-3 overflow-hidden rounded-full bg-white/10" aria-hidden="true">{group.rows.map((r,i)=><div key={r.currency} style={{width:r.weightPct+"%",backgroundColor:r.currency===UNKNOWN_CURRENCY?"#888":colors[i%colors.length]}}/>)}</div>:null}
       {(masked?[...group.rows].sort((a,b)=>a.currency.localeCompare(b.currency)):group.rows).map((r,i)=><div key={r.currency} className="space-y-1">
         <div className="flex justify-between gap-2 text-sm"><span>{r.currency}</span><span className="tabular-nums">{fmt(r.valueCzk)} · {weight(r.weightPct)}</span></div>
         {!masked?<div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full" style={{width:r.weightPct+"%",backgroundColor:r.currency===UNKNOWN_CURRENCY?"#888":colors[i%colors.length]}}/></div>:null}
       </div>)}
       {!group.rows.length?<p className="text-xs text-[var(--muted)]">Bez kladně oceněných pozic.</p>:null}
     </section>)}
   </div>
   <section className="finance-surface space-y-3 p-4"><h2 className="text-base font-semibold">Průnik měn</h2><p className="text-xs text-[var(--muted)]">Každá pozice je v právě jedné dvojici měn. Součet dvojic odpovídá hodnotě výběru, není dalším majetkem.</p>
     <button type="button" className="finance-action" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?"Skrýt dvojice":"Zobrazit dvojice měn"} ({d.pairs.length})</button>
     {expanded?<div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[480px] text-left"><thead><tr><th>Instrument</th><th>Ocenění</th><th className="text-right">Pozice</th><th className="text-right">Hodnota</th><th className="text-right">Podíl</th></tr></thead><tbody>
       {(masked?[...d.pairs].sort((a,b)=>a.instrumentCurrency.localeCompare(b.instrumentCurrency)||a.valuationCurrency.localeCompare(b.valuationCurrency)):d.pairs).map(r=><tr key={JSON.stringify([r.instrumentCurrency,r.valuationCurrency])}><td>{r.instrumentCurrency}</td><td>{r.valuationCurrency}</td><td className="text-right">{r.holdingCount}</td><td className="text-right">{fmt(r.valueCzk)}</td><td className="text-right">{weight(d.totalCzk>0?r.valueCzk/d.totalCzk*100:0)}</td></tr>)}
     </tbody></table></div>:null}
   </section>
   <p className="text-xs leading-5 text-[var(--muted)]">Jde o poslední uložené kladné hodnoty investičních pozic, ne o jednotný živý snapshot nebo úplné čisté jmění. Hotovost účtů se znovu nepřičítá (může se překrývat s pozicemi). GBX/GBp se seskupuje pod GBP; korunové hodnoty se znovu nedělí stem. Neznámé nebo nepodporované kódy jsou výslovně neurčené. Měna instrumentu ani ocenění není skutečná ekonomická měnová expozice: ETF může obsahovat jiné měny, kryptoměna není USD jen proto, že je v USD oceněna. Neodhadujeme měnové zajištění ani dopad změny kurzu na cenu podkladu.</p>
 </div>;
}
