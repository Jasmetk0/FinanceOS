import Link from "next/link";
import { Pill, SectionCard, StatCard } from "@/components/ui";
import { ScrollableAnalysisTable } from "@/components/scrollable-analysis-table";
import { getPortfolioHistoryChart, getPerformanceData } from "@/lib/server/analytics";
import { PortfolioHistoryChart } from "@/components/portfolio-history-chart";
import { DataFreshnessBadge } from "@/components/data-freshness-badge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function pct(value: number | null) {
  return value === null
    ? "—"
    : value.toLocaleString("cs-CZ", {
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }) + " %";
}

export default function PerformancePage() {
  const data = getPerformanceData();
  const chart = getPortfolioHistoryChart();

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
      <Pill>Výnosy očištěné o vklady</Pill>
      <div className="mt-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Výkonnost
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
          Výnos oddělený od vkladů a výběrů. XIRR používá časování evidovaných
          externích peněžních toků a doložené konečné ocenění portfolia.
        </p>
      </div>

      <section className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard
          label={data.totals.incompleteValuationCount ? "Známá hodnota účtů" : data.totals.staleValuationCount ? "Poslední evidovaná hodnota účtů" : "Investiční majetek"}
          value={data.accounts.length ? data.totals.currentValueCzk : null}
          format="currency"
          hint={data.totals.incompleteValuationCount ? "Součet oceněné části aktiv; část hodnoty není známá" : data.totals.staleValuationCount ? "Součet posledních evidovaných hodnot, nikoli aktuální ocenění portfolia" : "Investiční účty · kryptoměny · P2P"}
        />
        <StatCard
          label={
            (data.totals.unclassifiedFlowCount > 0 || data.totals.incompleteHistoryCount > 0)
              ? "Známé čisté vklady"
              : "Čisté vklady"
          }
          value={data.totals.netContributedCzk}
          format="currency"
          hint={
            (data.totals.unclassifiedFlowCount > 0 || data.totals.incompleteHistoryCount > 0)
              ? "Pouze doložené a bezpečně klasifikované vlastní vklady/výběry"
              : "Vlastní kapitál bez externích odměn"
          }
        />
        <StatCard
          label="Externí odměny"
          value={data.totals.externalRewardsCzk}
          format="currency"
          hint="Např. Trading 212 cashback nebo Investown referral/promo; není to vlastní vklad ani investiční výnos"
          positive={data.totals.externalRewardsCzk > 0}
        />
        <StatCard
          label="Odhad zisku"
          value={data.accounts.length ? data.totals.estimatedProfitCzk : null}
          format="currency"
          hint={data.totals.portfolioTransfersCzk
            ? "Zisk zohledňuje i čistý přesun mezi Invest a CFD ve výši " +
              data.totals.portfolioTransfersCzk.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) + " Kč."
            : "Aktuální hodnota mínus vlastní kapitál a externí odměny"}
          positive={
            !data.accounts.length || data.totals.estimatedProfitCzk === null
              ? undefined
              : data.totals.estimatedProfitCzk >= 0
          }
        />
        <StatCard
          label="Jednoduchý výnos"
          value={data.totals.simpleReturnPct}
          format="percent"
          hint="Odhad zisku / kladný kapitál pro výpočet výnosu; bez anualizace"
          positive={data.totals.simpleReturnPct === null ? undefined : data.totals.simpleReturnPct > 0}
        />
        <StatCard
          label="XIRR"
          value={data.totals.xirrPct}
          format="percent"
          hint={
            data.totals.xirrPct === null
              ? "Nedoložená data nebo neurčitelný výnos"
              : "Roční peněžně vážený výnos"
          }
          positive={
            data.totals.xirrPct === null
              ? undefined
              : data.totals.xirrPct >= 0
          }
        />
      </section>

      {data.totals.performanceStatus === "partial" ? (
        <div className="mt-4 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[0.05] p-4">
          <p className="text-sm font-semibold text-[var(--warning)]">
            Celkový výkon je dočasně neúplný
          </p>
          {data.totals.incompleteHistoryCount > 0 ? (
            <p data-incomplete-capital-history className="mt-2 max-w-5xl text-xs leading-5 text-[var(--muted)]">
              Není doložená celá historie vkladů a investic. Počet dotčených účtů: {data.totals.incompleteHistoryCount}.
              Čisté vklady zahrnují pouze načtené pohyby. Samotná aktuální hodnota nedoplní chybějící historii pro zisk a výnos.
            </p>
          ) : null}
          {data.totals.incompleteValuationCount > 0 ? (
            <p data-incomplete-valuation className="mt-2 max-w-5xl text-xs leading-5 text-[var(--muted)]">
              Chybí ocenění části aktiv. Počet dotčených účtů: {data.totals.incompleteValuationCount}.
              Zobrazená hodnota je pouze známý součet. Celkový zisk, jednoduchý výnos a XIRR čekají na úplné ocenění.
            </p>
          ) : null}
          {data.totals.staleValuationCount ? (
            <p className="mt-2 max-w-5xl text-xs leading-5 text-[var(--muted)]">
              {data.totals.staleValuationCount} investiční účet
              {data.totals.staleValuationCount === 1 ? "" : "ů"} nemá hodnotu
              doloženou až k dnešku. FinanceOS proto nepřenáší poslední známou
              hodnotu do současnosti a nevymýšlí aktuální zisk ani XIRR.
            </p>
          ) : null}
          {data.totals.unclassifiedFlowCount > 0 ? (
            <p className="mt-2 max-w-5xl text-xs leading-5 text-[var(--muted)]">
              FinanceOS má {data.totals.unclassifiedFlowCount} investiční
              cash-flow záznam{data.totals.unclassifiedFlowCount === 1 ? "" : "ů"},
              u kterých chybí spolehlivá klasifikace nebo korunová hodnota. Proto nezobrazuje celkový odhad
              zisku ani XIRR jako přesné číslo. Známá hodnota těchto toků je
              přibližně{" "}
              {data.totals.knownUnclassifiedFlowCzk.toLocaleString("cs-CZ", {
                maximumFractionDigits: 0,
              })}{" "}
              Kč.
              {data.totals.unlinkedWalletTransferCount
                ? " Z toho " +
                  data.totals.unlinkedWalletTransferCount +
                  " záznamů jsou nepropojené on-chain převody."
                : ""}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4">
        <SectionCard title="Jak porovnávat výnosy" subtitle="Tři odlišné metody, nikoli zaměnitelné ukazatele">
          <div className="grid gap-3 lg:grid-cols-3" data-return-methodology>
            <div className="rounded-xl border border-[var(--border)] p-3"><h3 className="text-sm font-semibold">Jednoduchý výnos</h3><p className="mt-2 text-xs leading-5 text-[var(--muted)]">Odhad zisku dělený kladným kapitálem pro výpočet výnosu. Nezohledňuje časování vkladů a není ročním výnosem.</p></div>
            <div className="rounded-xl border border-[var(--border)] p-3"><h3 className="text-sm font-semibold">XIRR · roční výnos</h3><p className="mt-2 text-xs leading-5 text-[var(--muted)]">Peněžně vážený výnos z evidovaných toků, na bázi 365,2425 dne. Vyžaduje kladné i záporné toky a nenulový časový odstup. Při více změnách znamének může existovat více řešení; hledá se kořen v omezeném rozsahu, nikoli důkaz jednoznačnosti.</p></div>
            <div className="rounded-xl border border-[var(--border)] p-3"><h3 className="text-sm font-semibold">Modified Dietz · odhad TWR</h3><p className="mt-2 text-xs leading-5 text-[var(--muted)]">Výnos očištěný o časově vážené toky ve zvoleném období. Řetězený odhad vyžaduje dostupná dílčí ocenění a není přesným TWR ani anualizovaným XIRR.</p><Link href="/indices?compare=1" prefetch={false} className="mt-2 inline-flex text-xs font-semibold text-[var(--accent)] underline">Otevřít benchmark a odhad TWR</Link></div>
          </div>
          <p className="mt-3 text-xs leading-5 text-[var(--muted)]">Nedostupný výsledek se zobrazuje pomlčkou. Ani vypočtený výnos nepotvrzuje úplnost neimportované historie.</p>
        </SectionCard>
      </div>

      <div className="mt-4">
        <SectionCard
          title="Zisk a ztráta vůči vkladům"
          subtitle="Porovnej skutečnou hodnotu s vloženým kapitálem, filtruj platformy i období"
          action={<Link href="/indices?compare=1" prefetch={false} className="finance-action">Benchmark v Kč ↗</Link>}
        >
          <PortfolioHistoryChart data={chart} defaultMetric="profit" />
        </SectionCard>
      </div>

      <div className="mt-4">
        <SectionCard
          title="Výkon podle účtu"
          subtitle="Hodnoty vycházejí z evidovaných toků. Úplnost historie není potvrzena samotným výpočtem."
        >
          <p className="mb-3 text-xs leading-5 text-[var(--muted)]">Přiřazený kapitál = čisté vklady + interní přesuny dovnitř − interní přesuny ven. Kapitál pro výpočet výnosu navíc zahrnuje externí odměny. Evidovaná hodnota může být neaktuální; sleduj označení u účtu.</p>
          {data.accounts.length ? (
            <ScrollableAnalysisTable label="Výkonnost jednotlivých účtů">
              <table className="w-full min-w-[1380px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-white/8 text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    <th className="pb-3 font-medium">Účet</th>
                    <th className="pb-3 text-right font-medium">Evidovaná hodnota</th>
                    <th className="pb-3 text-right font-medium">Externí vklady</th>
                    <th className="pb-3 text-right font-medium">Externí výběry</th>
                    <th className="pb-3 text-right font-medium">Externí odměny</th>
                    <th className="pb-3 text-right font-medium">Přesuny dovnitř</th>
                    <th className="pb-3 text-right font-medium">Přesuny ven</th>
                    <th className="pb-3 text-right font-medium">Čisté vklady</th>
                    <th className="pb-3 text-right font-medium">Přiřazený kapitál</th>
                    <th className="pb-3 text-right font-medium">Kapitál pro výpočet výnosu</th>
                    <th className="pb-3 text-right font-medium">Odhad zisku / ztráty</th>
                    <th className="pb-3 text-right font-medium">Jednoduchý výnos</th>
                    <th className="pb-3 text-right font-medium">XIRR</th>
                  </tr>
                </thead>
                <tbody>
                  {data.accounts.map((account) => (
                    <tr
                      key={account.id}
                      data-performance-account={account.id}
                      className="border-b border-white/6 last:border-0"
                    >
                      <td className="py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{account.name}</p>
                          <DataFreshnessBadge
                            freshness={account.dataFreshness}
                            compact
                          />
                        </div>
                        {!account.valuationComplete ? <p className="mt-1 text-xs text-[var(--warning)]">Chybí ocenění části aktiv</p> : null}
                        {!account.capitalHistoryComplete ? <p className="mt-1 text-xs text-[var(--warning)]">Není doložená celá historie vkladů a investic</p> : null}
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {account.provider} · {account.externalFlowCount} externích toků
                          {account.unclassifiedFlowCount
                            ? " · " +
                              account.unclassifiedFlowCount +
                              " nevyřešených toků"
                            : ""}
                        </p>
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {account.currentValueCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 0,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {account.depositsCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 0,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {account.withdrawalsCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 0,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {account.externalRewardsCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 0,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {account.transferInCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 0,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {account.transferOutCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 0,
                        })}{" "}
                        Kč
                      </td>
                      <td data-performance-capital="net" className="py-4 text-right font-mono text-sm">
                        {account.netContributedCzk.toLocaleString("cs-CZ", {maximumFractionDigits:0})} Kč
                      </td>
                      <td data-performance-capital="attributed" className="py-4 text-right font-mono text-sm">
                        {account.capitalAttributedCzk.toLocaleString("cs-CZ", {maximumFractionDigits:0})} Kč
                      </td>
                      <td data-performance-capital="return-base" className="py-4 text-right font-mono text-sm">
                        {account.performanceExternalCapitalCzk.toLocaleString("cs-CZ", {maximumFractionDigits:0})} Kč
                      </td>
                      <td
                        className={[
                          "py-4 text-right font-mono text-sm",
                          account.estimatedProfitCzk === null
                            ? "text-[var(--muted)]"
                            : account.estimatedProfitCzk > 0
                              ? "text-[var(--accent)]"
                              : account.estimatedProfitCzk < 0
                                ? "text-[var(--danger)]"
                                : "",
                        ].join(" ")}
                      >
                        {account.estimatedProfitCzk === null
                          ? "—"
                          : `${account.estimatedProfitCzk > 0 ? "+" : ""}${account.estimatedProfitCzk.toLocaleString(
                              "cs-CZ",
                              { maximumFractionDigits: 0 },
                            )} Kč`}
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {pct(account.simpleReturnPct)}
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {pct(account.xirrPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableAnalysisTable>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Připoj investiční účet nebo importuj Mintos.
            </p>
          )}
        </SectionCard>
      </div>

      <div className="mt-4 rounded-3xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-5">
        <p className="text-sm font-semibold">Jak číst tato čísla</p>
        <p className="mt-2 max-w-5xl text-sm leading-6 text-[var(--muted)]">
          Nákupy a prodeje uvnitř účtu nejsou externí cash flow. Cashback a
          podobné odměny zvenku nejsou vlastní vklad, ale při výpočtu investičního
          výnosu se odečtou jako externí reward capital, aby nezvyšovaly výkon
          akcií. Přesun mezi
          vlastními platformami nebo peněženkami také nemění celkové vložené
          peníze v portfoliu. U konkrétního provideru se ale carried book value
          přesunu odečte/přičte, takže například Kraken → Phantom nezůstane
          navždy vedený jako kapitál na Krakenu. Neidentifikované on-chain
          převody jsou viditelně označené místo toho, aby je FinanceOS svévolně
          vydával za bankovní výběr.
        </p>
      </div>
    </main>
  );
}
