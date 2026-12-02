"use client";
import {useMemo,useState} from "react";
import {simulateRebalance,type RebalanceInput} from "@/lib/shared/rebalancing";
const names:Record<string,string>={etf:"ETF",stock:"Akcie",crypto:"Krypto",p2p:"P2P",cash:"Hotovost",other:"Ostatní"};
const money=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:0})+" Kč";
const pct=(n:number|null)=>n===null?"—":n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
export function RebalancingSimulator({rows,monthlyContributionCzk}:{rows:RebalanceInput[];monthlyContributionCzk:number}){
 const [override,setOverride]=useState<string|null>(null),[months,setMonths]=useState("12"),[extra,setExtra]=useState("0"),[masked,setMasked]=useState(false);
 const monthly=override??String(monthlyContributionCzk);
 const data=useMemo(()=>{try{return {result:simulateRebalance(rows,monthly.trim()?Number(monthly):NaN,months.trim()?Number(months):NaN,extra.trim()?Number(extra):NaN),error:""};}catch(e){return {result:null,error:e instanceof Error?e.message:String(e)};}},[rows,monthly,months,extra]);
 const fmt=(n:number|null)=>masked?"••••":money(n),weight=(n:number|null)=>masked?"••••":pct(n);
 const d=data.result;
 return <div className="space-y-3" data-rebalancing-simulator>
   <p className="text-xs leading-5 text-[var(--muted)]">Používá poslední uložené cílové váhy a evidenci investičního plánu. Žádné objednávky, změny plánu ani automatické prodeje. Ceny zůstávají konstantní, bez poplatků, daní, výnosů a omezení likvidity.</p>
   <button type="button" className="finance-action" aria-pressed={masked} onClick={()=>setMasked(v=>!v)}>{masked?"Zobrazit hodnoty":"Skrýt hodnoty"}</button>
   {!masked?<div className="grid gap-2 sm:grid-cols-3">
     <label className="text-xs">Měsíční příspěvek (Kč)<input type="number" min="0" max="100000000" value={monthly} onChange={e=>setOverride(e.target.value)} aria-label="Měsíční příspěvek rebalancování" className="finance-field mt-1 h-10 w-full"/></label>
     <label className="text-xs">Horizont (měsíce)<input type="number" min="0" max="120" step="1" value={months} onChange={e=>setMonths(e.target.value)} aria-label="Horizont rebalancování" className="finance-field mt-1 h-10 w-full"/></label>
     <label className="text-xs">Jednorázový příspěvek (Kč)<input type="number" min="0" max="1000000000" value={extra} onChange={e=>setExtra(e.target.value)} aria-label="Jednorázový příspěvek rebalancování" className="finance-field mt-1 h-10 w-full"/></label>
   </div>:null}
   {!masked?<button type="button" className="finance-action" onClick={()=>{setOverride(null);setMonths("12");setExtra("0");}}>Obnovit výchozí scénář</button>:null}
   {!d?<p role="status" className="text-sm text-[var(--warning)]">{data.error}</p>:<>
     {d.normalized?<p className="text-xs text-[var(--muted)]">Uložené váhy ({pct(d.targetSum)}) jsou pro simulaci normalizované na přesných 100 %.</p>:null}
     <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
       {([["Nový kapitál",fmt(d.contributionCzk)],["Hodnota po vkladech",fmt(d.finalCzk)],["Nejmenší kapitál navíc bez prodeje",fmt(d.minimumAdditionalCzk)],["Min. měsíce bez prodeje",masked?"••••":d.minimumMonths===null?"Nelze určit":String(d.minimumMonths)]] as const).map(([label,v])=><div key={label} className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{v}</p></div>)}
     </div>
     <div className="grid gap-2 sm:grid-cols-2">
       <div className="rounded-xl border border-[var(--border)] p-3"><h3 className="text-sm font-semibold">Pouze nové vklady</h3><p className="mt-1 text-xs text-[var(--muted)]">Největší odchylka po vkladech</p><p className="text-xl tabular-nums">{weight(d.maxDriftPct)}</p></div>
       <div className="rounded-xl border border-[var(--border)] p-3"><h3 className="text-sm font-semibold">Přesné dorovnání s prodeji</h3><p className="mt-1 text-xs text-[var(--muted)]">Hypotetické nákupy {fmt(d.fullBuyCzk)} · prodeje {fmt(d.fullSellCzk)}</p><p className="text-xl tabular-nums">{d.finalCzk>0?weight(0):"—"}</p></div>
     </div>
     <div className="finance-scrollbar overflow-x-auto"><table className="finance-data-table w-full min-w-[780px] text-left"><thead><tr>{["Třída","Nyní","Cíl","Pouze vklad","Váha po vkladu","Odchylka (p. b.)","Přesné dorovnání ± Kč"].map((v,i)=><th key={v} className={i?"text-right":""}>{v}</th>)}</tr></thead><tbody>
       {d.rows.map(r=><tr key={r.assetClass}><th scope="row">{names[r.assetClass]??r.assetClass}</th><td className="text-right">{weight(r.currentPct)}</td><td className="text-right">{weight(r.targetPct)}</td><td className="text-right">{fmt(r.contributionCzk)}</td><td className="text-right">{weight(r.afterPct)}</td><td className="text-right">{masked?"••••":r.driftPct===null?"—":r.driftPct.toLocaleString("cs-CZ",{maximumFractionDigits:2,signDisplay:"exceptZero"})}</td><td className="text-right">{masked?"••••":r.fullDeltaCzk>0?"+"+money(r.fullDeltaCzk):money(r.fullDeltaCzk)}</td></tr>)}
     </tbody></table></div>
     <p className="text-xs leading-5 text-[var(--muted)]">Varianta bez prodeje rozděluje celý kapitál z horizontu jednorázově poměrně podle kladných mezer vůči cílové konečné hodnotě, nikoli jako měsíční rozpis obchodů. Minimální kapitál je celkový dodatečný vklad potřebný k přesnému cíli při nezměněných cenách; minimální měsíce zohledňují zadaný jednorázový příspěvek. Pokud má existující pozice nulovou cílovou váhu, nelze ji přesně dorovnat bez prodeje. Záporné evidované hodnoty simulaci blokují. Nezohledňuje jednotlivé instrumenty, limity X-Ray, dostupnost hotovosti, daně, ani DCA fáze. Částky jsou matematické, zobrazené zaokrouhleně.</p>
   </>}
 </div>;
}
