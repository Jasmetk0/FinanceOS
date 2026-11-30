import Link from "next/link";
import {Suspense} from "react";
import {getMarketIndexRows} from "@/lib/server/market-index-history";
import {getCzkRates} from "@/lib/server/fx";
import {historicalRowsToCzk} from "@/lib/shared/historical-index-czk";
import {normalizeMarketSelection} from "@/lib/shared/market-index-benchmarks.mjs";
import {HistoricalCrisisReplay} from "@/components/historical-crisis-replay";
import {HistoricalCalibrationPanel} from "@/components/historical-calibration-panel";

export const runtime="nodejs";
export const dynamic="force-dynamic";

async function CzkHistory({ids,asOf}:{ids:string[];asOf:string}){
 const native=await getMarketIndexRows(ids);
 const rows=await historicalRowsToCzk(native,asOf,getCzkRates,process.env.FINANCEOS_EXTERNAL_PRICE_FETCH!=="off");
 return <div className="space-y-4">
   <section className="finance-surface space-y-2 p-4">
     <h2 className="text-sm font-semibold">Audit korunových řad</h2>
     {rows.map((r,i)=><div key={r.id} className="rounded-lg border border-[var(--border)] p-3 text-xs">
       <p className="font-semibold">{r.name} · {native[i].currency} → CZK · {r.points.length} přepočtených bodů</p>
       <p className="text-[var(--muted)]">{r.points[0]?.date??"—"} až {r.points.at(-1)?.date??"—"} · {r.source}</p>
       {r.warning?<p className="mt-1 text-[var(--warning)]">{r.warning}</p>:null}
     </div>)}
   </section>
   <HistoricalCrisisReplay rows={rows} asOf={asOf} czk/>
   <HistoricalCalibrationPanel rows={rows} asOf={asOf} czk/>
 </div>;
}

export default async function IndexCzkPage({searchParams}:{searchParams:Promise<{ids?:string|string[]}>}){
 const params=await searchParams,ids=normalizeMarketSelection(params.ids) as string[];
 const asOf=new Date().toISOString().slice(0,10);
 return <main className="mx-auto w-full max-w-[1500px] space-y-4 p-4 sm:p-6 lg:p-8">
   <div className="flex flex-wrap items-end justify-between gap-3"><div>
     <span className="finance-eyebrow">FinanceOS / Světové indexy</span>
     <h1 className="mt-2 text-3xl font-semibold">Historická analytika v CZK</h1>
     <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">Denní závěry indexů násobíme historickými kurzy ČNB (Kč za jednotku původní měny). Pokud v daný den fixing nevznikl, používá se poslední dostupný fixing, maximálně 9 kalendářních dní zpět. Fixing a závěr trhu nemusí mít shodný čas. Jde o nezajištěnou modelovou hodnotu, nikoli kurz skutečného obchodu nebo cenu ETF. Dnešní nedokončené údaje jsou vyřazené.</p>
   </div><Link href={"/indices?ids="+encodeURIComponent(ids.join(","))} className="finance-action" prefetch={false}>← Indexy a změna výběru</Link></div>
   <Suspense fallback={<p role="status" className="finance-surface p-4 text-sm">Načítám indexovou historii a historické fixingy ČNB…</p>}><CzkHistory ids={ids} asOf={asOf}/></Suspense>
 </main>;
}
