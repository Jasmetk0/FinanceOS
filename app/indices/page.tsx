import Link from "next/link";
import { Suspense } from "react";
import { Pill } from "@/components/ui";
import { MarketIndexExplorer } from "@/components/market-index-explorer";
import { getMarketIndexRows } from "@/lib/server/market-index-history";
import { normalizeMarketSelection } from "@/lib/shared/market-index-benchmarks.mjs";
import { getBenchmarkEvidence } from "@/lib/server/analytics";
import { buildPortfolioBenchmarks } from "@/lib/server/portfolio-benchmark";
import { PortfolioBenchmarkCard } from "@/components/portfolio-benchmark-card";
import {BENCHMARK_PERIODS,normalizeBenchmarkPeriod,type BenchmarkPeriod} from "@/lib/shared/benchmark-period";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function MarketIndexLoader({ ids, asOfDate, compare, period }: { ids: string[]; asOfDate: string; compare: boolean; period:BenchmarkPeriod }) {
  const rows = await getMarketIndexRows(ids);
  const comparison=compare?await buildPortfolioBenchmarks(rows,asOfDate,getBenchmarkEvidence(asOfDate),period):null;
  return <div className="space-y-4">{comparison?<PortfolioBenchmarkCard comparison={comparison}/>:null}<MarketIndexExplorer rows={rows} selectedIds={ids} asOfDate={asOfDate} portfolioCompare={compare} benchmarkPeriod={period} /></div>;
}

export default async function IndicesPage({
  searchParams,
}: {
  searchParams: Promise<{ids?: string | string[]; compare?: string; bp?: string}>;
}) {
  const params = await searchParams;
  const ids = normalizeMarketSelection(params.ids) as string[];
  const asOfDate = new Date().toISOString().slice(0, 10);
  const period=normalizeBenchmarkPeriod(params.bp);

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
      <Pill>Trhy · skutečné indexy · denní data</Pill>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Světové indexy</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
            Sleduj S&P 500, Nasdaq-100, FTSE All-World a další světové indexy.
            Porovnávej jejich reálnou historii na stejných obchodních dnech,
            ne ceny náhodně podobných ETF.
          </p>
        </div>
        <div className="flex flex-wrap gap-2"><Link href="/investments" prefetch={false} className="finance-action">← Moje investice</Link><Link href={"/indices/czk?ids="+encodeURIComponent(ids.join(","))} prefetch={false} className="finance-action">Historická analytika v Kč ↗</Link><Link href={"/indices?ids="+encodeURIComponent(ids.join(","))+(params.compare==="1"?"":"&compare=1&bp="+period)} prefetch={false} className="finance-action">{params.compare==="1"?"Skrýt benchmark portfolia":"Porovnat s portfoliem v Kč"}</Link></div>
      </div>
      {params.compare==="1"?<div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Období korunového benchmarku"><span className="text-xs text-[var(--muted)]">Období benchmarku:</span>{BENCHMARK_PERIODS.map(p=><Link key={p} href={"/indices?ids="+encodeURIComponent(ids.join(","))+"&compare=1&bp="+p} prefetch={false} aria-current={p===period?"page":undefined} className={"finance-action "+(p===period?"finance-action-primary":"")}>{p==="MAX"?"Maximum (do 10 let)":p}</Link>)}</div>:null}
      <div className="mt-5">
        <Suspense fallback={
          <section className="finance-surface p-6" aria-live="polite">
            <p className="text-sm font-semibold">Načítám ověřitelnou historii indexů…</p>
            <p className="mt-2 text-xs text-[var(--muted)]">
              Externí cenová data mohou být opožděná nebo nedostupná.
              Historická srovnání nevymýšlíme.
            </p>
          </section>
        }>
          <MarketIndexLoader ids={ids} asOfDate={asOfDate} compare={params.compare==="1"} period={period} />
        </Suspense>
      </div>
    </main>
  );
}
