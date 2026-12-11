import Link from "next/link";
import type { CSSProperties } from "react";
import { Pill, SectionCard, StatCard } from "@/components/ui";
import { SyncButton } from "@/components/sync-button";
import { getDashboardData, getPortfolioHistoryChart } from "@/lib/server/analytics";
import { PortfolioHistoryChart } from "@/components/portfolio-history-chart";
import { PortfolioAllocationChart } from "@/components/portfolio-allocation-chart";
import { providerColor, providerLabel } from "@/lib/provider-visuals";
import { DataFreshnessBadge } from "@/components/data-freshness-badge";
import { DashboardWorkspace } from "@/components/dashboard-workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function Home() {
  const data = getDashboardData({ includePortfolioSeries: false });
  const chart = getPortfolioHistoryChart();
  const hasPortfolioData =
    data.connections.length > 0 ||
    data.accounts.some((account) => account.provider !== "manual");
  const staleAccounts = data.accounts.filter((account) => account.dataFreshness.status === "stale");
  const quickLinks = [
    { href: "/performance", title: "Výkonnost", description: "Zisk a výnos", symbol: "chart" },
    { href: "/cash-flow", title: "Peněžní toky", description: "Vklady a výběry", symbol: "flow" },
    { href: "/investments", title: "Investice", description: "Aktuální pozice", symbol: "invest" },
    { href: "/investments#allocation-chart", title: "Rozložení", description: "Váhy a podíly", symbol: "pie" },
    { href: "/connections", title: "Propojení", description: "API a importy", symbol: "link" },
  ];

  return (
    <main data-finance-mask-dashboard="" className="finance-dashboard mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8">
      <div className="finance-dashboard-heading mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Pill>{hasPortfolioData ? "Osobní investiční centrum" : "Začni připojením účtu"}</Pill>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-.055em] sm:text-[2.85rem]">
            Přehled majetku
          </h1>
          <p className="mt-3 max-w-2xl text-[13px] leading-6 text-[var(--muted)] sm:text-[15px]">
            Všechny investice na jednom místě. Sleduj hodnotu portfolia,
            výkonnost a skutečné vklady napříč platformami.
          </p>
        </div>
        <SyncButton />
      </div>

      {!hasPortfolioData ? (
        <div className="mb-4 rounded-3xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] p-5">
          <p className="font-medium">Připoj první investiční účet</p>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            API klíče se ukládají pouze lokálně, šifrovaně. FinanceOS
            nepotřebuje oprávnění k obchodování ani k výběrům.
          </p>
          <Link
            href="/connections"
            prefetch={false}
            className="mt-4 inline-flex rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--dashboard-on-accent,#07100d)]"
          >
            Připojit účet
          </Link>
        </div>
      ) : null}

      <section data-finance-mask-stats="" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          featured
          label={data.summary.valuationComplete ? "Celkový majetek" : "Známá hodnota majetku"}
          value={data.summary.netWorthCzk}
          format="currency"
          hint={
            !data.summary.valuationComplete
              ? "Součet oceněné části majetku; u části aktiv chybí cena"
              : data.summary.unclassifiedCzk
              ? "Včetně přiznané nezařazené hodnoty"
              : "Součet posledních doložených hodnot účtů"
          }
        />
        <StatCard
          label={data.summary.valuationComplete ? "Investovaná hodnota" : "Známá investovaná hodnota"}
          value={data.summary.investedCzk}
          format="currency"
          hint="Investiční část připojených účtů"
        />
        <StatCard
          label="Nerealizovaný P/L"
          value={data.summary.unrealizedPnlCzk}
          format="currency"
          hint={
            data.summary.unrealizedPnlCzk === null
              ? "Nedostatek dat pro kompletní P/L"
              : "Kde ho provider poskytuje"
          }
          positive={
            data.summary.unrealizedPnlCzk === null
              ? undefined
              : data.summary.unrealizedPnlCzk >= 0
          }
        />
        <StatCard
          label="Hotovost"
          value={data.summary.cashCzk}
          format="currency"
          hint="Pouze známá hotovost; nezařazená hodnota se sem nepočítá"
        />
      </section>

      <nav data-finance-mask-safe="" aria-label="Rychlé odkazy" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {quickLinks.map((item) => (
          <Link key={item.href} href={item.href} prefetch={false} className="finance-quick-link group min-w-0">
            <span className="finance-quick-icon">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                {item.symbol === "chart" ? <><path d="M3 17 9 11l4 4 8-9"/><path d="M15 6h6v6"/></> : null}
                {item.symbol === "flow" ? <><path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4"/></> : null}
                {item.symbol === "invest" ? <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 15v-4m4 4V8m4 7v-6"/></> : null}
                {item.symbol === "pie" ? <><path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M13 3v8h8a8 8 0 0 0-8-8z"/></> : null}
                {item.symbol === "link" ? <><path d="M9 7V4m6 3V4M7 7h10v5a5 5 0 0 1-10 0V7ZM12 17v4"/></> : null}
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold tracking-[-.01em] text-[var(--foreground)]">{item.title}</span>
              <span className="mt-1 block text-[11px] leading-[1.45] text-[var(--muted)]">{item.description}</span>
            </span>
            <span aria-hidden="true" className="ml-auto shrink-0 text-[13px] text-[var(--muted)] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--accent)]">↗</span>
          </Link>
        ))}
      </nav>

      {!data.summary.valuationComplete ? (
        <div role="status" data-incomplete-valuation className="mt-4 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[.055] px-4 py-3.5">
          <p className="text-sm font-semibold text-[var(--warning)]">Chybí ocenění části aktiv</p>
          <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
            Počet dotčených účtů: {data.summary.incompleteValuationCount}. Zobrazený součet obsahuje pouze známou hodnotu.
            Aktuální synchronizace sama nepotvrzuje ocenění všech aktiv.
          </p>
          <Link href="/accounts" prefetch={false} className="mt-2 inline-flex text-xs font-semibold text-[var(--warning)] underline underline-offset-4">Zkontrolovat ocenění účtů →</Link>
        </div>
      ) : null}

      {staleAccounts.length > 0 ? (
        <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[.055] px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold text-[var(--warning)]">Některé údaje nemusí být aktuální</p>
            <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
              {staleAccounts.length} {staleAccounts.length === 1 ? "účet má" : "účtů má"} starší doložená data. Poslední hodnotu nezaměňuj za dnešní ocenění.
            </p>
          </div>
          <Link href="/accounts" prefetch={false} className="shrink-0 text-xs font-semibold text-[var(--warning)] underline underline-offset-4 hover:text-[var(--foreground)]">
            Zkontrolovat účty →
          </Link>
        </div>
      ) : null}

      {Math.abs(data.summary.unclassifiedCzk) > 0.01 ? (
        <div className="mt-4 rounded-2xl border border-[var(--warning)]/25 bg-[var(--warning)]/[0.05] p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold">Nezařazená hodnota v provider datech</p>
              <p className="mt-1 max-w-4xl text-xs leading-5 text-[var(--muted)]">
                FinanceOS ji zahrnuje do celkového majetku, protože ji provider
                uvádí v account total, ale nevydává ji za hotovost ani investici,
                dokud ji neumíme bezpečně vysvětlit.
              </p>
            </div>
            <p className="shrink-0 font-mono text-sm text-[var(--warning)]">
              {data.summary.unclassifiedCzk.toLocaleString("cs-CZ", {
                maximumFractionDigits: 2,
              })}{" "}
              Kč
            </p>
          </div>
        </div>
      ) : null}

      <DashboardWorkspace
        history={(
        <SectionCard
          title="Vývoj investičního portfolia"
          subtitle="Hodnota, čisté vklady a skutečný výsledek · filtrování podle období a platformy"
          action={<Link href="/history" prefetch={false} className="text-xs font-semibold text-[var(--accent)] hover:underline">Detailní historie ↗</Link>}
        >
          <PortfolioHistoryChart data={chart} compact />
        </SectionCard>
        )}
        accounts={(
        <SectionCard
          title="Účty"
          subtitle="Hodnota a aktuálnost dat jednotlivých platforem"
          action={<Link href="/accounts" prefetch={false} className="text-xs font-semibold text-[var(--accent)] hover:underline">Všechny účty ↗</Link>}
        >
          {data.accounts.length ? (
            <div className="space-y-4">
              {data.accounts.slice(0, 5).map((account) => {
                const share = data.summary.netWorthCzk
                  ? Math.max(
                      0,
                      Math.min(
                        100,
                        (account.valueCzk / data.summary.netWorthCzk) * 100,
                      ),
                    )
                  : 0;
                return (
                  <div key={account.id} className="rounded-[15px] p-2.5 transition hover:bg-white/[.035]">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="finance-provider-mark mt-0.5 !h-9 !w-9" style={{ "--provider-color": providerColor(account.provider) } as CSSProperties}>
                          {providerLabel(account.provider).slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={"/accounts/" + encodeURIComponent(account.id)}
                            className="text-[13px] font-semibold transition hover:text-[var(--accent)]"
                          >
                            {account.name}
                          </Link>
                          <DataFreshnessBadge
                            freshness={account.dataFreshness}
                            compact
                          />
                        </div>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {account.type} · {providerLabel(account.provider)}
                          {account.reconciliationStatus === "warning"
                            ? " · reconciliation warning"
                            : ""}
                        </p>
                        {Math.abs(account.unclassifiedValueCzk) > 0.01 ? (
                          <p className="mt-1 text-[10px] text-[var(--warning)]">
                            Nezařazeno{" "}
                            {account.unclassifiedValueCzk.toLocaleString("cs-CZ", {
                              maximumFractionDigits: 2,
                            })}{" "}
                            Kč
                          </p>
                        ) : null}
                        </div>
                      </div>
                      <p className="shrink-0 text-right text-[13px] font-semibold tabular-nums">
                        {account.valueCzk.toLocaleString("cs-CZ", {
                          maximumFractionDigits: 0,
                        })}{" "}
                        Kč
                        {!account.valuationComplete ? <span className="mt-1 block text-[10px] font-normal text-[var(--warning)]">Známá hodnota · ocenění neúplné</span> : null}
                      </p>
                    </div>
                    <div className="finance-meter mt-3">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${share}%`,
                          backgroundColor: providerColor(account.provider),
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              {data.accounts.length > 5 ? (
                <Link href="/accounts" prefetch={false} className="finance-action flex w-full justify-center">
                  Zobrazit dalších {data.accounts.length - 5} účtů →
                </Link>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-[var(--muted)]">Zatím žádná data.</p>
          )}
        </SectionCard>
        )}
        allocation={(
        <SectionCard
          title={data.summary.valuationComplete ? "Rozložení portfolia" : "Rozložení oceněné části portfolia"}
          subtitle={data.summary.valuationComplete ? "Interaktivní graf podle tříd aktiv, platforem a pozic" : "Váhy vycházejí ze známých hodnot; neoceněná aktiva nejsou zahrnutá"}
          action={<Link href="/investments#allocation-chart" prefetch={false} className="text-xs font-semibold text-[var(--accent)] hover:underline">Detail rozložení ↗</Link>}
        >
          <PortfolioAllocationChart
            allocation={data.allocation}
            accounts={data.accounts}
            holdings={data.holdings}
            netWorthCzk={data.summary.netWorthCzk}
            compact
          />
        </SectionCard>
        )}
        activity={(
        <SectionCard title="Poslední aktivita" subtitle="Nejnovější záznamy ze všech účtů" action={<Link href="/transactions" prefetch={false} className="text-xs font-semibold text-[var(--accent)] hover:underline">Všechny transakce ↗</Link>}>
          {data.recentTransactions.length ? (
            <div className="divide-y divide-white/7">
              {data.recentTransactions.slice(0, 6).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-4 rounded-lg py-3.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {tx.symbol || tx.note || tx.kind}
                    </p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {tx.accountName} ·{" "}
                      {new Date(tx.occurredAt).toLocaleDateString("cs-CZ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-medium tabular-nums">
                      {tx.amountCzk === null
                        ? `${tx.amount.toLocaleString("cs-CZ")} ${tx.currency}`
                        : `${tx.amountCzk.toLocaleString("cs-CZ", {
                            maximumFractionDigits: 0,
                          })} Kč`}
                    </p>
                    <p className="mt-1 text-xs uppercase text-[var(--muted)]">
                      {tx.kind}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Zatím žádné transakce.
            </p>
          )}
        </SectionCard>
        )}
      />
    </main>
  );
}
