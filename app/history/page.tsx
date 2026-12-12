import { FinancialTimeMachine } from "@/components/financial-time-machine";
import { Pill, SectionCard, StatCard } from "@/components/ui";
import { ScrollableAnalysisTable } from "@/components/scrollable-analysis-table";
import { getHistoryData } from "@/lib/server/analytics";
import { getAgeGoalSettings } from "@/lib/server/age-goal";
import { buildHistoricalAgePoints } from "@/lib/shared/historical-age";
import { isValidBirthDate } from "@/lib/simulator/age";
import { HistoricalPriceImporter } from "@/components/historical-price-importer";
import {
  listPriceImportAssets,
  reconstructPricedHoldingsHistory,
} from "@/lib/server/historical-prices";
import {
  InteractiveTimeSeriesChart,
  PortfolioHistoryChart,
} from "@/components/portfolio-history-chart";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function HistoryPage() {
  const data = getHistoryData();
  const priceAssets = listPriceImportAssets();
  const reconstructed = reconstructPricedHoldingsHistory();
  const asOf = new Date().toISOString().slice(0,10);
  const ageGoal = getAgeGoalSettings();
  const validBirthDate = ageGoal.birthDate && isValidBirthDate(ageGoal.birthDate,asOf) ? ageGoal.birthDate : null;
  const ageSnapshots = buildHistoricalAgePoints(validBirthDate,asOf,data.chart.points).reverse().slice(0,30);

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
      <Pill>Historická data</Pill>
      <div className="mt-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Historie
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
          Odděleně sledujeme historii transakcí, externích vkladů a skutečných
          snímků hodnoty podle tržních cen. FinanceOS tak nepředstírá přesnost tam, kde
          ještě nemá historické tržní ceny.
        </p>
      </div>

      <nav aria-label="Rychlé sekce historie" className="mt-5 flex flex-wrap gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)]/95 p-2 backdrop-blur-xl lg:sticky lg:top-[74px] lg:z-20">
        {[
          { href: "#history-time-machine", label: "Časostroj" },
          { href: "#history-by-age", label: "Majetek podle věku" },
          { href: "#history-flows", label: "Vklady a výběry" },
          { href: "#history-chart", label: "Vývoj portfolia" },
          { href: "#history-reconstruction", label: "Rekonstrukce" },
          { href: "#history-prices", label: "Pokrytí cen" },
          { href: "#history-import", label: "Import cen" },
          { href: "#history-coverage", label: "Pokrytí účtů" },
        ].map((item) => (
          <a key={item.href} href={item.href} className="rounded-lg px-3 py-2 text-xs font-semibold text-[var(--muted)] transition hover:bg-[var(--accent)]/[.09] hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]">{item.label}</a>
        ))}
      </nav>

      <section className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <StatCard
          label="Známé čisté vklady"
          value={data.summary.netContributedCzk}
          format="currency"
          hint="Vklady − výběry − platby kartou + vratky"
        />
        <StatCard
          label="Běžné vklady"
          value={data.summary.depositsCzk}
          format="currency"
        />
        <StatCard
          label="Běžné výběry"
          value={data.summary.withdrawalsCzk}
          format="currency"
        />
        <StatCard
          label="Čistá útrata 212 Card"
          value={data.summary.netCardSpendCzk}
          format="currency"
          hint="Platby kartou minus vratky"
        />
        <StatCard
          label="Externí odměny"
          value={data.summary.externalRewardsCzk}
          format="currency"
          hint="Např. Trading 212 cashback; není to vlastní vklad"
          positive={data.summary.externalRewardsCzk > 0}
        />
        <StatCard
          label="Snímky hodnoty portfolia"
          value={data.snapshots.length}
          hint={
            data.summary.firstSnapshot
              ? "Od " +
                new Date(
                  data.summary.firstSnapshot + "T12:00:00",
                ).toLocaleDateString("cs-CZ")
              : "Zatím bez snímku"
          }
        />
      </section>

      {data.summary.unresolvedCashFlowCount > 0 ||
      data.summary.unresolvedWalletTransferCount > 0 ||
      data.summary.unresolvedAdjustmentCount > 0 ? (
        <div className="mt-4 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[0.05] p-4">
          <p className="text-sm font-semibold text-[var(--warning)]">
            Část historie má nedoložené údaje
          </p>
          <p className="mt-2 max-w-5xl text-xs leading-5 text-[var(--muted)]">
            {data.summary.unresolvedCashFlowCount > 0
              ? data.summary.unresolvedCashFlowCount +
                " záznamů peněžních toků (" +
                data.summary.unresolvedCashFlowCzk.toLocaleString("cs-CZ", {
                  maximumFractionDigits: 0,
                }) +
                " Kč známé hodnoty) nemá doloženou klasifikaci nebo korunovou hodnotu. "
              : ""}
            {data.summary.unresolvedAdjustmentCount > 0
              ? data.summary.unresolvedAdjustmentCount +
                " nerozpoznaných transakčních typů (" +
                data.summary.unresolvedAdjustmentCzk.toLocaleString("cs-CZ", {
                  maximumFractionDigits: 2,
                }) +
                " Kč známé absolutní hodnoty) blokuje P/L a výnos od prvního takového záznamu, dokud není jejich význam bezpečně určen. "
              : ""}
            {data.summary.unresolvedWalletTransferCount > 0
              ? data.summary.unresolvedWalletTransferCount +
                " on-chain přesunů zatím není propojeno s vlastním účtem nebo peněženkou."
              : ""}
          </p>
        </div>
      ) : null}

      <div id="history-time-machine" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard title="Finanční časostroj" subtitle="Historické evidence k vybranému kalendářnímu dni, bez dopočítávání chybějících hodnot">
          <FinancialTimeMachine points={data.chart.points} flows={data.chart.cashFlows} reconstruction={reconstructed.series} asOf={asOf} birthDate={validBirthDate} goal={{targetAge:ageGoal.targetAge,targetMonthlyIncomeCzk:ageGoal.targetMonthlyIncomeCzk,withdrawalRatePct:ageGoal.withdrawalRatePct}} />
        </SectionCard>
      </div>

      <div id="history-by-age" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard
          title="Historická hodnota investičních účtů podle věku"
          subtitle="Poslední bod s úplným pokrytím v existující řadě v každém dosaženém věku"
        >
          {!validBirthDate ? (
            <p className="text-sm leading-6 text-[var(--muted)]">
              Nejprve si <a href="/simulator#age-goal-heading" className="font-semibold text-[var(--accent)] underline underline-offset-2">nastav datum narození ve finančním simulátoru</a>.
              Potom se zde dostupná historická ocenění seskupí podle věku.
            </p>
          ) : ageSnapshots.length ? (
            <ScrollableAnalysisTable label="Historická hodnota podle věku" maxHeight>
              <table className="finance-data-table w-full min-w-[400px] text-left">
                <thead>
                  <tr><th>Věk</th><th>Poslední evidovaný den</th><th className="text-right">Hodnota účtů</th></tr>
                </thead>
                <tbody>
                  {ageSnapshots.map(snapshot => (
                    <tr key={snapshot.age}>
                      <td className="font-semibold">{snapshot.age} let</td>
                      <td>{new Date(snapshot.date + "T12:00:00").toLocaleDateString("cs-CZ")}</td>
                      <td className="text-right tabular-nums">{snapshot.valueCzk.toLocaleString("cs-CZ", { maximumFractionDigits: 0 })} Kč</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableAnalysisTable>
          ) : <p className="text-sm text-[var(--muted)]">Zatím není dostupný žádný bod historické řady s úplným pokrytím.</p>}
          <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
            Nejde o kompletní historické čisté jmění ani o stav přímo v den narozenin. Řada může obsahovat dříve evidované hodnoty. Chybějící věkové milníky se nedopočítávají; nominální historické Kč nejsou srovnávány s cílem v dnešní kupní síle.
          </p>
        </SectionCard>
      </div>

      <div id="history-flows" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard
          title="Historie vkladů, výběrů a externích odměn"
          subtitle="Čisté vklady jsou vedené odděleně od cashbacku a dalších externích odměn"
        >
          {data.monthlyCapitalFlows.length ? (
            <ScrollableAnalysisTable label="Historie kapitálových toků">
              <table className="w-full min-w-[1180px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-white/8 text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    <th className="pb-3 font-medium">Měsíc</th>
                    <th className="pb-3 text-right font-medium">Běžné vklady</th>
                    <th className="pb-3 text-right font-medium">Běžné výběry</th>
                    <th className="pb-3 text-right font-medium">Platby kartou</th>
                    <th className="pb-3 text-right font-medium">Vratky plateb kartou</th>
                    <th className="pb-3 text-right font-medium">Čisté vklady</th>
                    <th className="pb-3 text-right font-medium">Externí odměny</th>
                    <th className="pb-3 text-right font-medium">Přesuny Invest / CFD</th>
                    <th className="pb-3 text-right font-medium">Kapitál pro výpočet zisku / ztráty</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.monthlyCapitalFlows].reverse().map((item) => (
                    <tr
                      key={item.month}
                      className="border-b border-white/6 last:border-0"
                    >
                      <td className="py-3 font-mono text-sm">{item.month}</td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.depositsCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.withdrawalsCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.cardSpendCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.cardRefundsCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.netContributedCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.externalRewardsCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        Kč
                      </td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.portfolioTransfersCzk.toLocaleString("cs-CZ", {maximumFractionDigits: 2})} Kč
                      </td>
                      <td className="py-3 text-right font-mono text-sm">
                        {item.capitalForPnlCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        Kč
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableAnalysisTable>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Zatím nejsou rozpoznané žádné externí investiční vklady nebo výběry.
            </p>
          )}
          <p className="mt-4 text-xs leading-5 text-[var(--muted)]">
            „Čisté vklady“ = běžné vklady − běžné výběry − platby kartou + vratky.
            Platby 212 Card se tedy počítají jako výběr stejně jako v Trading 212.
            „Kapitál pro výpočet zisku / ztráty“ navíc přidává externí odměny, aby cashback nezvyšoval
            vykázaný investiční výnos. Pokud sleduješ pouze Invest, doložené přesuny
            mezi Invest a CFD mění kapitál pro výpočet zisku a čisté vklady zůstávají stejné.
          </p>
        </SectionCard>
      </div>

      <div id="history-chart" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard
          title="Interaktivní historie investičního portfolia"
          subtitle="Přepínej hodnotu, čisté vklady, P/L a procentní výnos; filtruj období i jednotlivé platformy"
        >
          <PortfolioHistoryChart data={data.chart} />
          <p className="mt-4 text-xs leading-5 text-[var(--muted)]">
            U Kraken se vklady a výběry běžných měn berou z účetní historie platformy. Známý přesun
            mezi Kraken a vlastní Phantom peněženkou pouze přesune přiřazený kapitál
            mezi platformami, takže celkové čisté vklady nezmění. Nepropojené
            převody kryptoměn zůstávají raději nerozpoznané, než aby FinanceOS
            vymyslel jejich CZK hodnotu.
          </p>
        </SectionCard>
      </div>

      <div id="history-reconstruction" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard
          title="Rekonstruovaná hodnota pozic"
          subtitle="Částečný odhad z evidovaných změn množství a historických cen; bez hotovosti"
        >
          <div data-reconstruction-excluded={reconstructed.excludedAssetIds.length} className="mb-3 rounded-xl border border-[var(--border)] p-3 text-xs leading-5">
            <p className="font-semibold">Vyřazeno kvůli nejisté evidenci množství: {reconstructed.excludedAssetIds.length} instrumentů s evidovanými cenami.</p>
            <p className="text-[var(--muted)]">Počet se vztahuje k celé dostupné historii a instrumentům s alespoň jednou uloženou korunovou cenou (včetně neplatných hodnot); nezahrnuje všechny instrumenty bez cen. Nulový počet není potvrzením úplnosti.</p>
            {reconstructed.excludedAssetIds.length>0?<p className="mt-1 text-[var(--warning)]">Dotčené instrumenty jsou vyřazeny z celé křivky, včetně dat před nejasným záznamem. Podrobnosti jsou v tabulce pokrytí cen.</p>:null}
          </div>
          <InteractiveTimeSeriesChart
            data={reconstructed.series.map((item) => ({
              date: item.date,
              value: item.valueCzk,
            }))}
            label="Částečný odhad hodnoty pozic"
            valueFormat="currency"
            emptyText="Zatím není doložená žádná ocenitelná pozice. Chybí použitelné ceny nebo evidence množství."
          />
          {reconstructed.series.length ? (
            <p className="mt-4 text-xs leading-5 text-[var(--muted)]">
              Tato křivka není celkové historické čisté jmění. Dny bez oceněných pozic jsou mezery, nikoli nuly. Pro některé pozice může být použita poslední známá cena; křivka nezahrnuje hotovost ani vyřazené instrumenty.
            </p>
          ) : null}
        </SectionCard>
      </div>

      <div id="history-prices" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard
          title="Pokrytí historickými cenami"
          subtitle="Které instrumenty již mají importované denní závěrečné ceny"
        >
          {reconstructed.assetCoverage.length ? (
            <ScrollableAnalysisTable label="Pokrytí historickými cenami">
              <table className="w-full min-w-[820px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-white/8 text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    <th className="pb-3 font-medium">Instrument</th>
                    <th className="pb-3 font-medium">Platforma</th>
                    <th className="pb-3 text-right font-medium">Počet cen</th>
                    <th className="pb-3 font-medium">Cenové období</th>
                    <th className="pb-3 text-right font-medium">Bez přepočtu do CZK</th>
                    <th className="pb-3 font-medium">Evidence množství</th>
                  </tr>
                </thead>
                <tbody>
                  {reconstructed.assetCoverage.map((item) => (
                    <tr
                      key={item.assetId}
                      className="border-b border-white/6 last:border-0"
                    >
                      <td className="py-4">
                        <p className="text-sm font-medium">{item.symbol}</p>
                        <p className="mt-1 max-w-[280px] truncate text-xs text-[var(--muted)]">
                          {item.name}
                        </p>
                      </td>
                      <td className="py-4 text-sm text-[var(--muted)]">
                        {item.provider}
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {item.priceCount.toLocaleString("cs-CZ")}
                      </td>
                      <td className="py-4 text-sm text-[var(--muted)]">
                        {item.firstPrice && item.lastPrice
                          ? new Date(
                              item.firstPrice + "T12:00:00",
                            ).toLocaleDateString("cs-CZ") +
                            " → " +
                            new Date(
                              item.lastPrice + "T12:00:00",
                            ).toLocaleDateString("cs-CZ")
                          : "—"}
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {item.missingCzk.toLocaleString("cs-CZ")}
                      </td>
                      <td className="py-4 text-xs text-[var(--muted)]">{reconstructed.excludedAssetIds.includes(item.assetId)?"Vyřazeno: nejistá evidence":"Bez známé blokující chyby; úplnost nepotvrzena"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableAnalysisTable>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Zatím nebyly importovány žádné historické ceny.
            </p>
          )}
        </SectionCard>
      </div>

      <div id="history-import" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard
          title="Import historických cen"
          subtitle="CSV import pro zpětnou rekonstrukci hodnoty pozic"
        >
          <HistoricalPriceImporter assets={priceAssets} />
        </SectionCard>
      </div>

      <div id="history-coverage" className="mt-4 scroll-mt-24 lg:scroll-mt-44">
        <SectionCard
          title="Datové pokrytí účtů"
          subtitle="Přesně vidíš, jak hluboko sahají importovaná data a odkdy máme vlastní snímky hodnoty"
        >
          {data.coverage.length ? (
            <ScrollableAnalysisTable label="Datové pokrytí účtů">
              <table className="w-full min-w-[980px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-white/8 text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                    <th className="pb-3 font-medium">Účet</th>
                    <th className="pb-3 text-right font-medium">Transakce</th>
                    <th className="pb-3 font-medium">Nejstarší transakce</th>
                    <th className="pb-3 font-medium">Nejnovější transakce</th>
                    <th className="pb-3 text-right font-medium">Snímky hodnoty</th>
                    <th className="pb-3 font-medium">Období snímků</th>
                  </tr>
                </thead>
                <tbody>
                  {data.coverage.map((item) => (
                    <tr
                      key={item.id}
                      className="border-b border-white/6 last:border-0"
                    >
                      <td className="py-4">
                        <p className="text-sm font-medium">{item.name}</p>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {item.provider} · {item.type}
                        </p>
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {item.transactionCount.toLocaleString("cs-CZ")}
                      </td>
                      <td className="py-4 text-sm text-[var(--muted)]">
                        {item.oldestTransaction
                          ? new Date(item.oldestTransaction).toLocaleDateString(
                              "cs-CZ",
                            )
                          : "—"}
                      </td>
                      <td className="py-4 text-sm text-[var(--muted)]">
                        {item.newestTransaction
                          ? new Date(item.newestTransaction).toLocaleDateString(
                              "cs-CZ",
                            )
                          : "—"}
                      </td>
                      <td className="py-4 text-right font-mono text-sm">
                        {item.snapshotCount.toLocaleString("cs-CZ")}
                      </td>
                      <td className="py-4 text-sm text-[var(--muted)]">
                        {item.firstSnapshot
                          ? new Date(
                              item.firstSnapshot + "T12:00:00",
                            ).toLocaleDateString("cs-CZ") +
                            " → " +
                            new Date(
                              (item.lastSnapshot || item.firstSnapshot) +
                                "T12:00:00",
                            ).toLocaleDateString("cs-CZ")
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableAnalysisTable>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Zatím není k dispozici žádná historie.
            </p>
          )}
        </SectionCard>
      </div>

      <div className="mt-4 rounded-3xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-5">
        <p className="text-sm font-semibold">Přesnost historical reconstruction</p>
        <p className="mt-2 max-w-5xl text-sm leading-6 text-[var(--muted)]">
          Instrumenty s nevyřešenými korporátními plněními Trading 212 jsou z rekonstrukce pozic vynechány. Nejde o úplnou hodnotu portfolia. FinanceOS už umí historické close ceny importovat a z quantity změn
          rekonstruovat hodnotu pozic. Pro úplný historical net worth ještě
          potřebujeme pokrýt všechny držené assety a historickou hotovost.
          Skutečné denní snapshoty proto zůstávají oddělené od rekonstruované
          křivky.
        </p>
      </div>
    </main>
  );
}
