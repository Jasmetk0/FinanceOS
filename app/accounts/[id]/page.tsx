import Link from "next/link";
import { notFound } from "next/navigation";
import { DataFreshnessBadge } from "@/components/data-freshness-badge";
import { AccountDailyHistoryTable } from "@/components/account-daily-history-table";
import { PortfolioHistoryChart } from "@/components/portfolio-history-chart";
import { TransactionsTable } from "@/components/transactions-table";
import { Pill, SectionCard, StatCard } from "@/components/ui";
import { providerLabel } from "@/lib/provider-visuals";
import { getAccountDetail } from "@/lib/server/analytics";
import {trading212HistoryTraversalComplete,trading212ExportBackfillComplete} from "@/lib/shared/trading212-history-coverage.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function money(value: number | null) {
  if (value === null) return "—";
  return value.toLocaleString("cs-CZ", {
    maximumFractionDigits: Math.abs(value) < 1000 ? 2 : 0,
  }) + " Kč";
}

function pct(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return (value > 0 ? "+" : "") +
    value.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) +
    " %";
}

function sourceLabel(source: string) {
  if (source === "api_sync") return "Live API synchronizace";
  if (source === "statement") return "Importovaný výpis";
  if (source === "manual_override") return "Výpis + ruční aktuální stav";
  if (source === "manual") return "Ruční účet";
  return "Neurčený zdroj";
}

function dateTime(value: string | null) {
  return value ? new Date(value).toLocaleString("cs-CZ") : "—";
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

export default async function AccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const detail = getAccountDetail(decodeURIComponent(rawId));
  if (!detail) notFound();

  const performance = detail.performance;
  const incompleteCapitalHistory = performance?.capitalHistoryComplete === false;
  const isInvestown = detail.provider === "investown";
  const isStale = detail.dataFreshness.status === "stale";
  const investownInvestmentPnlCzk = isInvestown
    ? detail.realizedPnlCzk
    : null;
  const investownExternalRewardsCzk = isInvestown
    ? performance?.externalRewardsCzk ?? 0
    : 0;
  const investownTotalGainCzk =
    investownInvestmentPnlCzk === null
      ? null
      : investownInvestmentPnlCzk + investownExternalRewardsCzk;
  const apiReadCoverage = objectRecord(detail.sourceMetadata.apiReadCoverage);
  const syncState = objectRecord(detail.sourceMetadata.trading212SyncState);
  const cashDiagnostics = objectRecord(detail.sourceMetadata.trading212CashDiagnostics);
  const exportInventory = objectRecord(
    detail.sourceMetadata.fullExportActionInventory,
  );
  const exportActions = Array.isArray(exportInventory.actions)
    ? exportInventory.actions
        .map((item) => objectRecord(item))
        .filter((item) => typeof item.action === "string")
        .slice(0, 12)
    : [];

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
      <Link href="/accounts" className="text-sm text-[var(--muted)] transition hover:text-white">
        ← Všechny účty
      </Link>

      <div className="mt-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Pill>{providerLabel(detail.provider)}</Pill>
            <DataFreshnessBadge freshness={detail.dataFreshness} />
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            {detail.name}
          </h1>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {detail.type} · {detail.currency} · {detail.externalId}
          </p>
        </div>
        <div className="text-left lg:text-right">
          <p className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
            {detail.valuationComplete ? "Poslední doložená hodnota" : "Známá hodnota účtu"}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold">
            {money(detail.totalValueCzk)}
          </p>
        </div>
      </div>

      {!detail.valuationComplete ? (
        <div role="status" data-incomplete-valuation className="mt-5 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[0.05] p-4">
          <p className="text-sm font-semibold text-[var(--warning)]">Chybí ocenění části aktiv</p>
          <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
            Hodnota účtu zahrnuje pouze oceněná aktiva. Ani dnešní synchronizace neznamená úplné ocenění.
            Odhad celkového zisku a výnosu se zobrazí až s úplnými podklady.
          </p>
        </div>
      ) : null}

      {incompleteCapitalHistory ? (
        <div role="status" data-incomplete-capital-history className="mt-5 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[0.05] p-4">
          <p className="text-sm font-semibold text-[var(--warning)]">Není doložená celá historie vkladů a investic</p>
          <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
            Aktuální hodnota účtu může být známá, ale načtené pohyby nepokrývají jeho celou historii.
            Čisté vklady jsou pouze známou částí. Zisk a výnos vyžadují doplnění starších pohybů.
          </p>
        </div>
      ) : null}

      {isStale ? (
        <div className="mt-5 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[0.05] p-4">
          <p className="text-sm font-semibold text-[var(--warning)]">
            Účet nemá data až k dnešku
          </p>
          <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
            Poslední doložený stav je{" "}
            {detail.dataFreshness.coverageThrough
              ? new Date(detail.dataFreshness.coverageThrough + "T12:00:00").toLocaleDateString("cs-CZ")
              : "neznámý"}
            . FinanceOS proto nevydává starší hodnotu za dnešní výkon.
          </p>
        </div>
      ) : null}

      <nav aria-label="Rychlý přechod v detailu účtu" className="finance-scrollbar sticky top-[68px] z-20 -mx-1 mt-5 flex gap-1.5 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--background)]/95 p-2 backdrop-blur-xl lg:top-[74px]">
        {[
          { href: "#account-overview", label: "Přehled" },
          { href: "#account-history", label: "Graf a výkon" },
          ...(detail.dailyHistory.length ? [{ href: "#account-daily", label: "Denní historie" }] : []),
          { href: "#account-coverage", label: "Kvalita dat" },
          { href: "#account-holdings", label: isInvestown ? "Projekty" : "Pozice" },
          { href: "#account-transactions", label: "Transakce" },
        ].map((item) => (
          <a key={item.href} href={item.href} className="shrink-0 rounded-lg px-3 py-2 text-[11px] font-semibold text-[var(--muted)] transition hover:bg-[var(--accent)]/[.09] hover:text-[var(--accent)] focus-visible:text-[var(--accent)]">{item.label}</a>
        ))}
      </nav>

      <section
        id="account-overview"
        className={[
          "mt-5 scroll-mt-36 grid gap-3 sm:grid-cols-2",
          isInvestown ? "xl:grid-cols-6" : "xl:grid-cols-4",
        ].join(" ")}
      >
        <StatCard label={detail.valuationComplete ? "Celková hodnota" : "Známá hodnota účtu"} value={detail.totalValueCzk} format="currency" hint={detail.valuationComplete ? "Poslední doložená hodnota účtu" : "Část aktiv nemá doložené ocenění"} />
        <StatCard label="Hotovost" value={detail.cashValueCzk} format="currency" hint="Známá cash část účtu" />
        <StatCard
          label={detail.valuationComplete ? "Investováno" : "Známá investovaná hodnota"}
          value={detail.investedValueCzk}
          format="currency"
          hint={
            detail.holdings.length.toLocaleString("cs-CZ") +
            (isInvestown ? " aktivních projektů" : " aktuálních pozic")
          }
        />
        {isInvestown ? (
          <>
            <StatCard
              label="Investiční P/L"
              value={investownInvestmentPnlCzk}
              format="currency"
              hint={"Bez referral/kampaňových odměn · Simple return " + pct(performance?.simpleReturnPct)}
              positive={
                investownInvestmentPnlCzk === null
                  ? undefined
                  : investownInvestmentPnlCzk >= 0
              }
            />
            <StatCard
              label="Externí odměny"
              value={investownExternalRewardsCzk}
              format="currency"
              hint="Referral, promo a jiné odměny mimo investiční výnos"
              positive={investownExternalRewardsCzk >= 0}
            />
            <StatCard
              label="Celkový přírůstek"
              value={investownTotalGainCzk}
              format="currency"
              hint="Investiční P/L + externí odměny"
              positive={
                investownTotalGainCzk === null
                  ? undefined
                  : investownTotalGainCzk >= 0
              }
            />
          </>
        ) : (
          <StatCard
            label={
              performance?.estimatedProfitCzk !== null &&
              performance?.estimatedProfitCzk !== undefined
                ? "Odhad zisku"
                : "P/L pozic"
            }
            value={
              !detail.valuationComplete || incompleteCapitalHistory ? null : performance?.estimatedProfitCzk ??
              (detail.realizedPnlCzk !== null && detail.unrealizedPnlCzk !== null
                ? detail.realizedPnlCzk + detail.unrealizedPnlCzk
                : null)
            }
            format="currency"
            hint={
              performance?.estimatedProfitCzk !== null &&
              performance?.estimatedProfitCzk !== undefined
                ? "Simple return " + pct(performance.simpleReturnPct)
                : !detail.valuationComplete
                  ? "Zisk čeká na ocenění všech aktiv"
                  : incompleteCapitalHistory
                    ? "Zisk čeká na úplnou historii vkladů a investic"
                    : "Provider P/L pozic; celkový zisk čeká na úplné cash-flow"
            }
            positive={
              !detail.valuationComplete || incompleteCapitalHistory ? undefined : performance?.estimatedProfitCzk !== null &&
              performance?.estimatedProfitCzk !== undefined
                ? performance.estimatedProfitCzk >= 0
                : detail.realizedPnlCzk !== null && detail.unrealizedPnlCzk !== null
                  ? detail.realizedPnlCzk + detail.unrealizedPnlCzk >= 0
                  : undefined
            }
          />
        )}
      </section>

      <section id="account-history" className="mt-4 scroll-mt-36 grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(330px,0.75fr)]">
        <SectionCard title="Vývoj účtu" subtitle="Hodnota, vklady, P/L a výnos pouze pro tento účet">
          {detail.chart.points.length || detail.chart.cashFlows.length ? (
            <PortfolioHistoryChart data={detail.chart} compact />
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Pro tento účet zatím není uložená historická řada.
            </p>
          )}
          {detail.provider === "trading212" ? (
            <details className="mt-3 rounded-xl border border-[var(--border)] bg-white/[0.015] p-3 text-xs">
              <summary className="cursor-pointer font-semibold">
                Rozklad čistých vkladů Trading 212 · kontrola nesrovnalostí
              </summary>
              <p className="mt-2 leading-5 text-[var(--muted)]">
                Níže jsou pouze doložené pohyby uložené v FinanceOS.
                Rozdíl mezi příchozími a odchozími platbami
                neznamená skutečný zisk ani celoživotní saldo, pokud historie není kompletní.
              </p>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                {([
                  ["Potvrzené příchozí platby", cashDiagnostics.confirmedDepositsCzk],
                  ["Potvrzené odchozí platby včetně karty", cashDiagnostics.confirmedWithdrawalsCzk],
                  ["Z toho platby Trading 212 kartou", cashDiagnostics.confirmedCardSpendCzk],
                  ["Nerozpoznané příchozí platby", cashDiagnostics.unresolvedDepositsCzk],
                ] as Array<[string, unknown]>).map(([label, amount]) => (
                  <div key={label} className="rounded-lg border border-white/8 p-2.5">
                    <dt className="text-[var(--muted)]">{label}</dt>
                    <dd className="mt-1 font-semibold tabular-nums">
                      {typeof amount === "number" ? money(amount) : "—"}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-[11px] text-[var(--muted)]">
                Nevyplněné vklady se nedopočítávají z ceny akcií.
                Zkontroluj také stav dokončení historie na kartě Kvalita dat.
              </p>
            </details>
          ) : null}
        </SectionCard>

        <SectionCard
          title="Výkon"
          subtitle="Čisté vklady = externí vklady − externí výběry; interní transfery jsou vedené zvlášť"
        >
          {performance && performance.unclassifiedFlowCount > 0 ? (
            <div className="mb-4 rounded-xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-3 text-xs leading-5 text-[var(--muted)]">
              <span className="font-medium text-[var(--warning)]">
                Čisté vklady zatím nejsou kompletní.
              </span>{" "}
              FinanceOS má {performance.unclassifiedFlowCount} nevyřešených
              cash-flow záznamů. Známá část zatím vychází na{" "}
              {money(performance.netContributedCzk)}, ale dokud se nerozliší
              skutečné vklady od ostatních pohybů, nevydáváme ji za finální číslo.
            </div>
          ) : null}
          <dl className="space-y-4 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--muted)]">
                {isInvestown ? "Investiční XIRR" : "XIRR"}
              </dt>
              <dd className="font-mono">{pct(performance?.xirrPct)}</dd>
            </div>
            {isInvestown ? (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[var(--muted)]">Simple return</dt>
                <dd className="font-mono">{pct(performance?.simpleReturnPct)}</dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--muted)]">{incompleteCapitalHistory ? "Známé čisté vklady" : "Čisté vklady"}</dt>
              <dd className="font-mono">
                {(performance?.unclassifiedFlowCount ?? 0) > 0
                  ? "—"
                  : money(performance?.netContributedCzk ?? null)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--muted)]">Vklady</dt>
              <dd className="font-mono">{money(performance?.depositsCzk ?? null)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--muted)]">Výběry</dt>
              <dd className="font-mono">{money(performance?.withdrawalsCzk ?? null)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--muted)]">Transfery dovnitř</dt>
              <dd className="font-mono">{money(performance?.transferInCzk ?? null)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--muted)]">Transfery ven</dt>
              <dd className="font-mono">{money(performance?.transferOutCzk ?? null)}</dd>
            </div>
            {performance &&
            (Math.abs(performance.transferInCzk) > 0.01 ||
              Math.abs(performance.transferOutCzk) > 0.01) ? (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[var(--muted)]">Kapitál přiřazený účtu</dt>
                <dd className="font-mono">
                  {money(performance.capitalAttributedCzk)}
                </dd>
              </div>
            ) : null}
            <div className="border-t border-white/7 pt-4">
              {isInvestown ? (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[var(--muted)]">Investiční P/L</dt>
                    <dd className="font-mono">{money(investownInvestmentPnlCzk)}</dd>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <dt className="text-[var(--muted)]">Externí odměny</dt>
                    <dd className="font-mono">{money(investownExternalRewardsCzk)}</dd>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <dt className="text-[var(--muted)]">Celkový přírůstek</dt>
                    <dd className="font-mono">{money(investownTotalGainCzk)}</dd>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <dt className="text-[var(--muted)]">Nerealizované P/L</dt>
                    <dd className="font-mono">N/A</dd>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
                    Investown neposkytuje průběžné tržní ocenění úvěrů. Jistina
                    je proto vedena v nominální hodnotě a nerealizované P/L se
                    nevydává za nulu.
                  </p>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[var(--muted)]">Realizované P/L</dt>
                    <dd className="font-mono">{money(detail.realizedPnlCzk)}</dd>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <dt className="text-[var(--muted)]">Nerealizované P/L</dt>
                    <dd className="font-mono">{money(detail.unrealizedPnlCzk)}</dd>
                  </div>
                </>
              )}
            </div>
          </dl>
        </SectionCard>
      </section>

      {detail.dailyHistory.length ? (
        <section id="account-daily" className="mt-4 scroll-mt-36">
          <SectionCard
            title="Denní historie účtu"
            subtitle="Každý známý den: hodnota, cash, investice, vklady, výběry, kapitál, P/L a výnos"
          >
            <AccountDailyHistoryTable
              rows={detail.dailyHistory}
              provider={detail.provider}
            />
          </SectionCard>
        </section>
      ) : null}

      <section id="account-coverage" className="mt-4 scroll-mt-36 grid gap-4 xl:grid-cols-2">
        <SectionCard title="Datové pokrytí" subtitle="Jak moc tomuto účtu můžeme věřit">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[var(--muted)]">Zdroj</dt>
              <dd className="mt-1 font-medium">{sourceLabel(detail.dataFreshness.source)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Doloženo do</dt>
              <dd className="mt-1 font-mono">
                {detail.dataFreshness.coverageThrough
                  ? new Date(detail.dataFreshness.coverageThrough + "T12:00:00").toLocaleDateString("cs-CZ")
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">FinanceOS aktualizace</dt>
              <dd className="mt-1 font-mono">{dateTime(detail.updatedAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Transakce</dt>
              <dd className="mt-1 font-mono">{detail.coverage.transactionCount.toLocaleString("cs-CZ")}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">První transakce</dt>
              <dd className="mt-1 font-mono">{dateTime(detail.coverage.firstTransactionAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Poslední transakce</dt>
              <dd className="mt-1 font-mono">{dateTime(detail.coverage.lastTransactionAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Snapshoty</dt>
              <dd className="mt-1 font-mono">{detail.coverage.snapshotCount.toLocaleString("cs-CZ")}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Reconciliation</dt>
              <dd className="mt-1 font-mono">
                {isInvestown && detail.reconciliationStatus === "reconciled"
                  ? "ověřeno z plného výpisu"
                  : detail.reconciliationStatus}
              </dd>
            </div>
            {isInvestown ? (
              <div>
                <dt className="text-xs text-[var(--muted)]">Účetní rozdíl</dt>
                <dd
                  className={[
                    "mt-1 font-mono",
                    Math.abs(detail.reconciliationDifferenceCzk) > 0.05
                      ? "text-[var(--warning)]"
                      : "",
                  ].join(" ")}
                >
                  {money(detail.reconciliationDifferenceCzk)}
                </dd>
              </div>
            ) : null}
          </dl>

          {detail.sourceMetadata.importMode ||
          detail.sourceMetadata.balanceMode ||
          detail.sourceMetadata.costBasisStatus ||
          detail.sourceMetadata.lifetimeComplete !== null ? (
            <div className="mt-5 border-t border-white/7 pt-4">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted)]">
                Provider metadata
              </p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {detail.sourceMetadata.importMode ? (
                  <span className="rounded-full border border-white/8 px-2.5 py-1">{detail.sourceMetadata.importMode}</span>
                ) : null}
                {detail.sourceMetadata.balanceMode ? (
                  <span className="rounded-full border border-white/8 px-2.5 py-1">{detail.sourceMetadata.balanceMode}</span>
                ) : null}
                {detail.sourceMetadata.costBasisStatus ? (
                  <span className="rounded-full border border-white/8 px-2.5 py-1">cost basis {detail.sourceMetadata.costBasisStatus}</span>
                ) : null}
                {detail.sourceMetadata.lifetimeComplete !== null ? (
                  <span className="rounded-full border border-white/8 px-2.5 py-1">
                    lifetime {detail.sourceMetadata.lifetimeComplete ? "complete" : "partial"}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {detail.sourceMetadata.unknownTypes.length ? (
            <p className="mt-4 rounded-xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-3 text-xs leading-5 text-[var(--muted)]">
              Neznámé typy transakcí: {detail.sourceMetadata.unknownTypes.join(", ")}
            </p>
          ) : null}

          {detail.provider === "trading212" ? (
            <div className="mt-5 border-t border-white/7 pt-4">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted)]">
                Trading 212 API pokrytí
              </p>
              {Object.keys(apiReadCoverage).length ? (
                <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                {Object.entries(apiReadCoverage).map(([name, rawStatus]) => {
                  const status = objectRecord(rawStatus);
                  const ok = status.ok === true;
                  const count =
                    typeof status.count === "number" ? status.count : null;
                  return (
                    <div
                      key={name}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/7 px-3 py-2"
                    >
                      <span className="text-[var(--muted)]">{name}</span>
                      <span className={ok ? "font-mono" : "font-mono text-[var(--warning)]"}>
                        {ok
                          ? count === null
                            ? "OK"
                            : "OK · " + count.toLocaleString("cs-CZ")
                          : "nedostupné"}
                      </span>
                    </div>
                  );
                })}
                </div>
              ) : (
                <p className="mt-3 text-xs text-[var(--warning)]">
                  API coverage zatím není uložené. Proveď synchronizaci Trading 212.
                </p>
              )}

              <div className="mt-4 grid gap-2 text-xs sm:grid-cols-2">
                <div className="rounded-xl border border-white/7 px-3 py-2">
                  <span className="text-[var(--muted)]">Základní historie pohybů API</span>
                  <span className="ml-2 font-mono">
                    {trading212HistoryTraversalComplete(key=>syncState[key],["cash"])
                      ? "Prošla až na poslední stránku"
                      : "Doplňuje se po stránkách"}
                  </span>
                </div>
                <div className="rounded-xl border border-white/7 px-3 py-2">
                  <span className="text-[var(--muted)]">Podrobný export přes API</span>
                  <span className="ml-2 font-mono">
                    {trading212ExportBackfillComplete(key=>syncState[key])
                      ? "Historické intervaly zpracovány"
                      : syncState.card_export_pending
                        ? "Report se připravuje"
                        : syncState.card_export_last_error
                          ? "Chyba / automatický další pokus"
                          : "Zpětná historie se doplňuje"}
                  </span>
                </div>
                <div className="rounded-xl border border-white/7 px-3 py-2">
                  <span className="text-[var(--muted)]">Kontrola exportů od 1. 1. 2015</span>
                  <span className="ml-2 font-mono">
                    {syncState.card_export_backfill_end_v3
                      ? "Zpět do " + String(syncState.card_export_backfill_end_v3).slice(0, 10).split("-").reverse().join(".")
                      : "Ještě nezačala"}
                  </span>
                </div>
                <div className="rounded-xl border border-white/7 px-3 py-2">
                  <span className="text-[var(--muted)]">Historické obchody a dividendy</span>
                  <span className="ml-2 font-mono">
                    {trading212HistoryTraversalComplete(key=>syncState[key],["orders","dividends"])
                      ? "Paginace dokončena" : "Doplňují se"}
                  </span>
                </div>
              </div>
              <p className="mt-3 text-[11px] leading-5 text-[var(--muted)]">
                Export se žádá a stahuje automaticky pomocí Trading 212 API klíče.
                Neúplná historie se nedeklaruje jako úplná. Konec historického
                pokrytí je označen po úspěšném zpracování každého intervalu.
                Jde o účet Invest/ISA, nikoliv samostatný CFD ledger.
              </p>

              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <h4 className="text-xs font-semibold">
                  Proč mohou chybět vklady nebo výběry
                </h4>
                <p className="mt-1 text-[11px] leading-5 text-[var(--muted)]">
                  Toto jsou počty skutečně uložených položek Trading 212.
                  Nerozpoznané záznamy nejsou v čistých vkladech započtené.
                </p>
                <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                  {([
                    ["Potvrzené externí pohyby", cashDiagnostics.confirmedMovements],
                    ["Neověřené vklady", cashDiagnostics.unresolvedDeposits],
                    ["Chybí převod do CZK", cashDiagnostics.missingFxConversions],
                    ["Nespárované CSV doplňky", cashDiagnostics.unpairedCsvRows],
                    ["Samostatné CSV pohyby uznané do cash flow", cashDiagnostics.csvPrimaryRows],
                  ] as Array<[string, unknown]>).map(([label, count]) => (
                    <div key={label} className="flex items-center justify-between gap-3 rounded-lg border border-white/7 px-2.5 py-2">
                      <span className="text-[var(--muted)]">{label}</span>
                      <span className="font-mono tabular-nums">
                        {typeof count === "number" ? count.toLocaleString("cs-CZ") : "—"}
                      </span>
                    </div>
                  ))}
                  <div className="rounded-lg border border-white/7 px-2.5 py-2">
                    <span className="text-[var(--muted)]">Součet nerozpoznaných vkladů</span>
                    <strong className="ml-2 tabular-nums">
                      {typeof cashDiagnostics.unresolvedDepositsCzk === "number"
                        ? cashDiagnostics.unresolvedDepositsCzk.toLocaleString("cs-CZ", {
                            maximumFractionDigits: 0,
                          }) + " Kč"
                        : "—"}
                    </strong>
                  </div>
                </div>
                {typeof cashDiagnostics.firstUnresolvedDeposit === "string" ? (
                  <p className="mt-2 text-[11px] text-[var(--warning)]">
                    První nerozpoznaný vklad: {cashDiagnostics.firstUnresolvedDeposit.slice(0, 10)}
                  </p>
                ) : null}
              </div>

              {syncState.card_export_last_error ? (
                <p className="mt-3 rounded-xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-3 text-xs leading-5 text-[var(--warning)]">
                  Full export chyba: {String(syncState.card_export_last_error)}
                </p>
              ) : null}

              {exportActions.length ? (
                <div className="mt-4">
                  <p className="text-xs text-[var(--muted)]">
                    Akce nalezené v posledním plném API CSV reportu:
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {exportActions.map((item) => (
                      <span
                        key={String(item.action)}
                        className="rounded-full border border-white/8 px-2.5 py-1 text-xs"
                      >
                        {String(item.action)}
                        {typeof item.count === "number"
                          ? " · " + item.count.toLocaleString("cs-CZ")
                          : ""}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {detail.provider === "trading212" &&
          detail.sourceMetadata.historicalReconstruction ? (
            <div className="mt-5 border-t border-white/7 pt-4">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted)]">
                Denní rekonstrukce Trading 212
              </p>
              <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-[var(--muted)]">Kompletní dny</dt>
                  <dd className="mt-1 font-mono text-sm">
                    {Number(
                      detail.sourceMetadata.historicalReconstruction
                        .reconstructedDays ?? 0,
                    ).toLocaleString("cs-CZ")}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Neúplné dny</dt>
                  <dd className="mt-1 font-mono text-sm">
                    {Number(
                      detail.sourceMetadata.historicalReconstruction
                        .partialDays ?? 0,
                    ).toLocaleString("cs-CZ")}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Tituly s alespoň jednou cenou</dt>
                  <dd className="mt-1 font-mono text-sm">
                    {Number(
                      detail.sourceMetadata.historicalReconstruction
                        .assetsResolved ?? 0,
                    ).toLocaleString("cs-CZ")}
                    {" / "}
                    {Number(
                      detail.sourceMetadata.historicalReconstruction
                        .assetsTotal ?? 0,
                    ).toLocaleString("cs-CZ")}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Tituly čekající na doplnění cen</dt>
                  <dd className="mt-1 font-mono text-sm">
                    {Number(
                      detail.sourceMetadata.historicalReconstruction
                        .assetsPending ?? 0,
                    ).toLocaleString("cs-CZ")}
                    {" titulů"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Historie API</dt>
                  <dd className="mt-1 font-mono text-sm">
                    {detail.sourceMetadata.historicalReconstruction
                      .transactionHistoryComplete === true
                      ? "kompletní"
                      : "doplňuje se"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Neshody v počtu kusů</dt>
                  <dd className="mt-1 font-mono text-sm">
                    {Number(
                      detail.sourceMetadata.historicalReconstruction
                        .quantityMismatchCount ?? 0,
                    ).toLocaleString("cs-CZ")}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">
                    Nevysvětlená počáteční hotovost
                  </dt>
                  <dd className="mt-1 font-mono text-sm">
                    {money(
                      Number(
                        detail.sourceMetadata.historicalReconstruction
                          .openingCashResidualCzk ?? 0,
                      ),
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
                Denní hodnoty vycházejí z pohybů, závěrečných cen a historických kurzů ČNB.
                O víkendu lze použít páteční cenu. Při chybějící ceně, nesouladu množství
                nebo nevysvětlené hotovosti zůstává rekonstrukce odhadem bez výpočtu zisku.
                Přednost mají snímky z Trading 212.
              </p>
              {Array.isArray(
                detail.sourceMetadata.historicalReconstruction
                  .unresolvedAssets,
              ) &&
              detail.sourceMetadata.historicalReconstruction.unresolvedAssets
                .length ? (
                <p className="mt-3 rounded-xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-3 text-xs leading-5 text-[var(--muted)]">
                  Bez historické ceny zatím:{" "}
                  {detail.sourceMetadata.historicalReconstruction.unresolvedAssets
                    .map(String)
                    .join(", ")}
                </p>
              ) : null}
            </div>
          ) : null}
        </SectionCard>

        <SectionCard title="Struktura transakcí" subtitle="Počet záznamů podle typu">
          {detail.transactionKinds.length ? (
            <div className="space-y-3">
              {detail.transactionKinds.map((item) => {
                const share = detail.coverage.transactionCount
                  ? (item.count / detail.coverage.transactionCount) * 100
                  : 0;
                return (
                  <div key={item.kind}>
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span className="capitalize">{item.kind}</span>
                      <span className="font-mono text-[var(--muted)]">{item.count.toLocaleString("cs-CZ")}</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/6">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: Math.max(2, share) + "%" }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-[var(--muted)]">Tento účet zatím nemá transakční historii.</p>
          )}
        </SectionCard>
      </section>

      <section id="account-holdings" className="mt-4 scroll-mt-36">
        <SectionCard
          title={isInvestown ? "Aktuální Investown projekty" : "Aktuální pozice"}
          subtitle={
            detail.holdings.length.toLocaleString("cs-CZ") +
            (isInvestown ? " nesplacených / rezervovaných projektů" : " držených aktiv")
          }
        >
          {detail.holdings.length ? (
            isInvestown ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1450px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-white/8 text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                      <th className="pb-3 font-medium">Projekt</th>
                      <th className="pb-3 text-right font-medium">Nesplacená jistina</th>
                      <th className="pb-3 text-right font-medium">Rezervováno</th>
                      <th className="pb-3 text-right font-medium">Celkem investováno</th>
                      <th className="pb-3 text-right font-medium">Vrácená jistina</th>
                      <th className="pb-3 text-right font-medium">Běžný / ostatní výnos</th>
                      <th className="pb-3 text-right font-medium">Bonus + prodlení</th>
                      <th className="pb-3 text-right font-medium">Přijaté výnosy celkem</th>
                      <th className="pb-3 text-right font-medium">Vráceno celkem</th>
                      <th className="pb-3 text-right font-medium">Výnos / investováno</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.holdings.map((holding) => {
                      const p2p = holding.p2p;
                      const invested = p2p?.investedPrincipalCzk ?? null;
                      const returnedPrincipal =
                        p2p?.returnedPrincipalCzk ?? null;
                      const received = p2p?.receivedInterestCzk ?? null;
                      const ordinaryAndOther =
                        p2p
                          ? (p2p.ordinaryYieldCzk ?? 0) +
                            (p2p.otherYieldCzk ?? 0)
                          : null;
                      const bonusAndLate =
                        p2p
                          ? (p2p.bonusYieldCzk ?? 0) +
                            (p2p.penaltyYieldCzk ?? 0)
                          : null;
                      const totalReturned =
                        returnedPrincipal !== null && received !== null
                          ? returnedPrincipal + received
                          : null;
                      const projectReturn =
                        invested !== null && invested > 0 && received !== null
                          ? (received / invested) * 100
                          : null;

                      return (
                        <tr key={holding.id} className="border-b border-white/6 last:border-0">
                          <td className="py-4">
                            <Link
                              href={"/investments/" + encodeURIComponent(holding.symbol) + "?asset=" + encodeURIComponent(holding.assetId)}
                              className="font-medium transition hover:text-[var(--accent)]"
                            >
                              {holding.symbol}
                            </Link>
                            {p2p?.loanName || p2p?.projectType ? (
                              <p className="mt-1 max-w-[360px] truncate text-xs text-[var(--muted)]">
                                {[p2p.loanName, p2p.projectType].filter(Boolean).join(" · ")}
                              </p>
                            ) : null}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(p2p?.principalCzk ?? holding.marketValueCzk)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(p2p?.reservedOfferCzk ?? 0)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(invested)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(returnedPrincipal)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(ordinaryAndOther)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(bonusAndLate)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(received)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {money(totalReturned)}
                          </td>
                          <td className="py-4 text-right font-mono text-sm">
                            {pct(projectReturn)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
                  Běžný / ostatní výnos oddělujeme od bonusů, smluvních pokut
                  a zákonných úroků z prodlení. „Vráceno celkem“ je vrácená
                  jistina + všechny projektové výnosy. Výnos / investováno je
                  jednoduchý kumulativní poměr výnosů k historicky investované
                  jistině; nejde o XIRR ani průběžné tržní ocenění.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[850px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-white/8 text-xs uppercase tracking-[0.12em] text-[var(--muted)]">
                      <th className="pb-3 font-medium">Asset</th>
                      <th className="pb-3 font-medium">Class</th>
                      <th className="pb-3 text-right font-medium">Quantity</th>
                      <th className="pb-3 text-right font-medium">Avg. price</th>
                      <th className="pb-3 text-right font-medium">Current</th>
                      <th className="pb-3 text-right font-medium">Value</th>
                      <th className="pb-3 text-right font-medium">P/L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.holdings.map((holding) => (
                      <tr key={holding.id} className="border-b border-white/6 last:border-0">
                        <td className="py-4">
                          <Link
                            href={"/investments/" + encodeURIComponent(holding.symbol) + "?asset=" + encodeURIComponent(holding.assetId)}
                            className="font-medium transition hover:text-[var(--accent)]"
                          >
                            {holding.symbol}
                          </Link>
                          {holding.name !== holding.symbol ? (
                            <p className="mt-1 max-w-[320px] truncate text-xs text-[var(--muted)]">{holding.name}</p>
                          ) : null}
                        </td>
                        <td className="py-4 text-sm text-[var(--muted)]">{holding.assetClass}</td>
                        <td className="py-4 text-right font-mono text-sm">
                          {holding.quantity.toLocaleString("cs-CZ", { maximumFractionDigits: 8 })}
                        </td>
                        <td className="py-4 text-right font-mono text-sm">
                          {holding.averagePrice === null
                            ? "—"
                            : holding.averagePrice.toLocaleString("cs-CZ", { maximumFractionDigits: 4 }) + " " + holding.currency}
                        </td>
                        <td className="py-4 text-right font-mono text-sm">
                          {holding.currentPrice === null
                            ? "—"
                            : holding.currentPrice.toLocaleString("cs-CZ", { maximumFractionDigits: 4 }) + " " + holding.currency}
                        </td>
                        <td className="py-4 text-right font-mono text-sm">{money(holding.marketValueCzk)}</td>
                        <td className="py-4 text-right font-mono text-sm">{money(holding.unrealizedPnlCzk)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Tento účet momentálně nemá samostatně evidované pozice.
            </p>
          )}
        </SectionCard>
      </section>

      <section id="account-transactions" className="mt-4 scroll-mt-36">
        <SectionCard
          title="Transakce účtu"
          subtitle={"Nejnovějších " + detail.transactions.length.toLocaleString("cs-CZ") + " záznamů"}
        >
          <TransactionsTable transactions={detail.transactions} />
        </SectionCard>
      </section>
    </main>
  );
}
