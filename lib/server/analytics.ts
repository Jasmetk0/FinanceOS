import { hasCompleteAccountValuation } from "@/lib/shared/account-valuation";
import { hasCompleteMintosHistory } from "@/lib/shared/mintos-statement-coverage";
import { trading212HistoryTraversalComplete, trading212ExportBackfillComplete } from "@/lib/shared/trading212-history-coverage.mjs";
import {summarizeLedgerReportRows} from "@/lib/shared/ledger-report-totals";
import {ACCOUNT_FLOW_GAP,PORTFOLIO_FLOW_GAP,MISSING_EXTERNAL_CZK,VALID_CZK,VALID_TRANSFER_CZK} from "@/lib/server/performance-flow-gaps";
import { createRevisionReadCache } from "@/lib/server/revision-read-cache";
import { buildDailyContributionLedger, indexHistoryAccounts, historyProviderCoverage } from "@/lib/shared/history-timeline";
import { readAccountPerformanceFlows } from "@/lib/server/account-performance-flows";
import { solveXirr, type DatedCashFlow } from "@/lib/shared/xirr";
import { getP2pAllocationResidual } from "@/lib/server/dashboard-allocation.mjs";
import { selectInvestmentAsset, completeInvestmentPnl } from "@/lib/server/investment-identity.mjs";
import { readTransactionPage } from "@/lib/server/transaction-history.mjs";
import { isPerformanceExternalRewardCategory } from "@/lib/investown-semantics.mjs";
import { getDb } from "@/lib/server/db";
import { listConnections } from "@/lib/server/repository";

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pnlIsKnown(status: unknown) {
  return status === "available" || status === "not_applicable";
}

function pnlValue(value: unknown, status: unknown): number | null {
  return pnlIsKnown(status) ? num(value) : null;
}

export type AccountDataFreshnessStatus =
  | "current"
  | "stale"
  | "manual"
  | "unknown";

export type AccountDataFreshnessSource =
  | "api_sync"
  | "statement"
  | "manual_override"
  | "manual"
  | "unknown";

export interface AccountDataFreshness {
  status: AccountDataFreshnessStatus;
  source: AccountDataFreshnessSource;
  coverageThrough: string | null;
  missingSince: string | null;
  updatedAt: string | null;
}

function parseRawObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function isoDate(value: unknown): string | null {
  if (!value) return null;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime())
    ? null
    : parsed.toISOString().slice(0, 10);
}

function nextIsoDate(date: string): string {
  const parsed = new Date(date + "T00:00:00.000Z");
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
}

function isExternalRewardCategory(category: string) {
  return isPerformanceExternalRewardCategory(category);
}

function ownerCapitalDelta(
  provider: string,
  kind: string,
  amountCzk: number,
) {
  if (kind !== "deposit" && kind !== "withdrawal") return 0;

  // Native P2P statements carry the real economic sign. Preserve it so a
  // provider correction/reversal undoes the original capital flow instead of
  // being counted as a second deposit or withdrawal.
  if (provider === "investown" || provider === "mintos") {
    return amountCzk;
  }

  return kind === "deposit"
    ? Math.abs(amountCzk)
    : -Math.abs(amountCzk);
}

function transactionAccountingDate(row: {
  provider?: unknown;
  occurred_at?: unknown;
  raw_json?: unknown;
}): string {
  const provider = String(row.provider || "");
  if (provider === "investown") {
    const raw = parseRawObject(row.raw_json);
    for (const candidate of [raw.sourceDate, raw.occurredAt]) {
      if (typeof candidate !== "string") continue;
      const match = candidate.match(/^(\d{4}-\d{2}-\d{2})/);
      if (match?.[1]) return match[1];
    }
  }

  return String(row.occurred_at || "").slice(0, 10);
}

function accountDataFreshness(row: {
  provider?: unknown;
  updated_at?: unknown;
  raw_json?: unknown;
}): AccountDataFreshness {
  const provider = String(row.provider || "");
  const updatedAt =
    row.updated_at === null || row.updated_at === undefined
      ? null
      : String(row.updated_at);
  const updatedDate = isoDate(updatedAt);
  const raw = parseRawObject(row.raw_json);

  if (provider === "manual") {
    return {
      status: "manual",
      source: "manual",
      coverageThrough: updatedDate,
      missingSince: null,
      updatedAt,
    };
  }

  let source: AccountDataFreshnessSource = "unknown";
  let coverageThrough: string | null = null;

  const balanceMode =
    typeof raw.balanceMode === "string" ? raw.balanceMode : "";
  const importMode =
    typeof raw.importMode === "string" ? raw.importMode : "";
  const statementLastDate =
    typeof raw.statementLastDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.statementLastDate)
      ? raw.statementLastDate
      : null;
  const statementLastAt =
    statementLastDate ||
    (typeof raw.statementLastAt === "string"
      ? isoDate(raw.statementLastAt)
      : null);

  if (balanceMode === "manual-override" || importMode === "balance-only") {
    source = "manual_override";
    coverageThrough = updatedDate;
  } else if (
    statementLastAt &&
    (
      balanceMode === "derived-from-full-statement" ||
      provider === "investown" ||
      provider === "mintos"
    )
  ) {
    source = "statement";
    coverageThrough = statementLastAt;
  } else if (
    provider === "trading212" ||
    provider === "kraken" ||
    provider === "phantom"
  ) {
    source = "api_sync";
    coverageThrough = updatedDate;
  } else if (updatedDate) {
    source = "unknown";
    coverageThrough = updatedDate;
  }

  if (!coverageThrough) {
    return {
      status: "unknown",
      source,
      coverageThrough: null,
      missingSince: null,
      updatedAt,
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  if (coverageThrough >= today) {
    return {
      status: "current",
      source,
      coverageThrough,
      missingSince: null,
      updatedAt,
    };
  }

  return {
    status: "stale",
    source,
    coverageThrough,
    missingSince: nextIsoDate(coverageThrough),
    updatedAt,
  };
}

function readTrading212CapitalHistoryState(
  db: ReturnType<typeof getDb>,
  accounts: ReadonlyArray<{ provider?: unknown }>,
): ReadonlyMap<string, unknown> {
  if (!accounts.some(account => account.provider === "trading212")) return new Map();
  // Read only the bounded coverage contract, once for the whole account batch.
  // Provider caches and private export payloads are not needed for this decision.
  const rows = db.prepare(`
    SELECT key, value FROM provider_sync_state
    WHERE provider = 'trading212' AND key IN (
      'card_account_id',
      'history_v3:orders:complete', 'history_v3:orders:cursor', 'history_v3:orders:recent_cursor',
      'history_v3:dividends:complete', 'history_v3:dividends:cursor', 'history_v3:dividends:recent_cursor',
      'history_v3:cash:complete', 'history_v3:cash:cursor', 'history_v3:cash:recent_cursor',
      'card_export_backfill_version', 'card_export_backfill_complete_v3', 'card_export_backfill_end_v3'
    )
  `).all();
  return new Map(rows.map(row => [String(row.key), row.value]));
}

function hasCompleteAccountCapitalHistory(account: {
  id?: unknown;
  account_id?: unknown;
  provider?: unknown;
  raw_json?: unknown;
}, trading212State: ReadonlyMap<string, unknown>): boolean {
  // A known current balance does not prove the opening principal or all owner
  // contributions. Keep each provider's existing history evidence contract.
  if (String(account.provider) === "mintos") return hasCompleteMintosHistory(account.raw_json);
  if (account.provider === "kraken") {
    const audit = parseRawObject(account.raw_json).financeOsKrakenV2 as
      { key?: { hasHistoryRestriction?: boolean }; dailyHistory?: { status?: string } } | undefined;
    if (audit?.key?.hasHistoryRestriction) return false;
    if (audit) return audit.dailyHistory?.status === "ready";
  }
  if (String(account.provider) !== "trading212") return true;

  const readState = (key: string) => trading212State.get(key) ?? null;
  const accountId = account.id ?? account.account_id;
  // Sync state belongs to one broker account; another retained/legacy account
  // cannot inherit it. Missing state is unknown, not a completed CSV-only import.
  if (typeof accountId !== "string" || !accountId ||
      readState("card_account_id") !== accountId) return false;
  if (!trading212HistoryTraversalComplete(readState, ["orders", "dividends", "cash"]) ||
      !trading212ExportBackfillComplete(readState)) return false;

  // Reconstruction is best-effort and can lag the latest cursors. Current
  // traversal evidence above must always override an older raw true marker;
  // an explicit reconstruction gap remains incomplete until reassessed.
  const raw = parseRawObject(account.raw_json);
  const history = raw.financeOsHistoricalReconstruction;
  return !(history && typeof history === "object" && (
    (history as Record<string, unknown>).transactionHistoryComplete === false ||
    (history as Record<string, unknown>).cashHistoryComplete === false
  ));
}

function getCombinedSnapshotSeries(chart: ReturnType<typeof getPortfolioHistoryChartData>) {
  // History summary, export and the interactive chart must agree even on
  // dates when an active account has no usable valuation.
  return chart.points.flatMap(point => point.total.valueCzk === null
    ? [] : [{ date: point.date, valueCzk: point.total.valueCzk }]);
}

export interface PortfolioHistoryMetric {
  valueCzk: number | null;
  /** Reconstructed partial valuation, never to be presented as verified. */
  estimatedValueCzk?: number | null;
  contributedCzk: number;
  externalRewardsCzk: number;
  capitalAttributedCzk: number;
  profitCzk: number | null;
  returnPct: number | null;
}

export interface PortfolioHistoryCoverage {
  complete: boolean;
  performanceComplete?: boolean;
  knownProviders: string[];
  missingProviders: string[];
}

export interface PortfolioHistoryPoint {
  date: string;
  total: PortfolioHistoryMetric;
  providers: Record<string, PortfolioHistoryMetric>;
  coverage: PortfolioHistoryCoverage;
}

/**
 * Independent, ledger-backed timeline: a dated cash movement remains visible
 * even when no historical market-value snapshot exists for that day.
 * Amounts are cumulative KNOWN external owner contributions, not estimates
 * of cash balances or proof that all bank flows were imported.
 */
export interface PortfolioCashFlowPoint {
  date: string;
  totalCzk: number;
  providers: Record<string, number>;
  performanceComplete: boolean;
}

function historyMetric(
  valueCzk: number | null,
  contributedCzk: number,
  externalRewardsCzk: number,
  capitalAttributedCzk: number,
  performanceComplete = true,
): PortfolioHistoryMetric {
  const profitCzk =
    valueCzk === null || !performanceComplete
      ? null
      : valueCzk - capitalAttributedCzk;

  return {
    valueCzk,
    contributedCzk,
    externalRewardsCzk,
    capitalAttributedCzk,
    profitCzk,
    returnPct:
      profitCzk === null || capitalAttributedCzk <= 0
        ? null
        : (profitCzk / capitalAttributedCzk) * 100,
  };
}

// An intraday capture predating a later same-day movement cannot be
// compared to the closing capital. Use the indexed account/time range.
function laterActivitySql() {
  return `CASE WHEN s.source='provider' AND json_valid(s.raw_json) THEN
    CASE WHEN json_type(s.raw_json,'$.capturedAt')='text' THEN EXISTS(
      SELECT 1 FROM transactions tx
      WHERE tx.account_id=s.account_id
        AND tx.occurred_at>=substr(s.recorded_at,1,10)
        AND tx.occurred_at<date(substr(s.recorded_at,1,10),'+1 day')
        AND julianday(tx.occurred_at)>julianday(json_extract(s.raw_json,'$.capturedAt'))
        AND COALESCE(tx.raw_json,'') NOT LIKE '%"enrichmentOnly":true%'
    ) ELSE 0 END ELSE 0 END`;
}

function snapshotEvidence(row: Record<string, unknown>, provider: string) {
  const reasons: string[] = [];
  let usable = typeof row.total_value_czk === "number" && Number.isFinite(row.total_value_czk) &&
    ["verified", "reconstructed", "partial"].includes(String(row.snapshot_quality ?? row.quality));
  if (!usable) reasons.push("Neplatné ocenění");
  if (row.later_activity) {
    usable = false;
    reasons.push("Po snímku následoval další pohyb");
  }
  if (provider === "trading212" && row.source === "reconstructed") {
    const raw = parseRawObject(row.raw_json);
    const missing = Array.isArray(raw.missingPrices) ? raw.missingPrices : [];
    const mismatch = Array.isArray(raw.quantityMismatchAssets) ? raw.quantityMismatchAssets : [];
    if (missing.length) {
      // A subtotal that omits an entire position is not a market estimate.
      usable = false;
      reasons.push("Chybí cena pro " + missing.slice(0, 3).join(", ") + (missing.length > 3 ? "…" : ""));
    }
    if (Array.isArray(raw.missingCashRates) && raw.missingCashRates.length) {
      usable = false;
      reasons.push("Chybí kurz hotovosti pro " + raw.missingCashRates.slice(0, 3).join(", "));
    }
    if (Array.isArray(raw.negativeCashBalances) && raw.negativeCashBalances.length)
      reasons.push("Záporný zůstatek v " + raw.negativeCashBalances.slice(0, 3).join(", "));
    if (typeof raw.cashConversionMismatches === "number" && raw.cashConversionMismatches > 0)
      reasons.push("Nesouhlasí korunový přepočet pohybů");
    if (mismatch.length) reasons.push("Nesouhlasí množství u " + mismatch.length + " pozic");
    if (raw.cashHistoryComplete === false) reasons.push("Neúplné peněžní pohyby");
    if (typeof raw.openingCashResidualCzk === "number" && Math.abs(raw.openingCashResidualCzk) > 0.01)
      reasons.push("Nevysvětlená počáteční hotovost");
  }
  if ((row.snapshot_quality ?? row.quality) === "partial" && !reasons.length)
    reasons.push("Neúplné ocenění");
  return { usable, partial: reasons.length > 0, reasons };
}

function getPortfolioHistoryChartData(db: ReturnType<typeof getDb>) {
  const snapshotRows = db
    .prepare(`
      SELECT
        s.recorded_at,
        s.account_id,
        s.total_value_czk,
        s.quality AS snapshot_quality,
        s.source,
        CASE WHEN a.provider='trading212' AND s.source='reconstructed' THEN s.raw_json END AS raw_json,
        ${laterActivitySql()} AS later_activity,
        a.provider,
        a.type
      FROM snapshots s
      JOIN accounts a ON a.id = s.account_id
      WHERE a.type IN ('brokerage', 'crypto', 'p2p')
      ORDER BY s.recorded_at ASC, s.account_id ASC
    `)
    .all();

  const accountActivityRows = db
    .prepare(`
      SELECT
        a.id AS account_id,
        a.provider,
        a.updated_at,
        a.raw_json,
        (
          SELECT MIN(t.occurred_at)
          FROM transactions t
          WHERE t.account_id = a.id
        ) AS first_transaction,
        (
          SELECT MIN(s.recorded_at)
          FROM snapshots s
          WHERE s.account_id = a.id
        ) AS first_snapshot
      FROM accounts a
      WHERE a.type IN ('brokerage', 'crypto', 'p2p')
    `)
    .all();

  const trading212CapitalHistoryState = readTrading212CapitalHistoryState(db, accountActivityRows);
  const accountActivity = accountActivityRows.map((row) => {
    const provider = String(row.provider);
    const raw = parseRawObject(row.raw_json);
    const statementFirstDate =
      provider === "investown" &&
      typeof raw.statementFirstDate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.statementFirstDate)
        ? raw.statementFirstDate
        : null;
    const transactionDate = statementFirstDate ||
      (row.first_transaction
        ? String(row.first_transaction).slice(0, 10)
        : null);
    const snapshotDate = row.first_snapshot
      ? String(row.first_snapshot).slice(0, 10)
      : null;
    const startDate =
      transactionDate && snapshotDate
        ? transactionDate < snapshotDate
          ? transactionDate
          : snapshotDate
        : transactionDate || snapshotDate;

    const freshness = accountDataFreshness(row);

    return {
      accountId: String(row.account_id),
      provider,
      startDate,
      capitalHistoryComplete: hasCompleteAccountCapitalHistory(row, trading212CapitalHistoryState),
      valueThroughDate:
        freshness.status === "manual" ? null : freshness.coverageThrough,
    };
  });

  const unlinkedWalletRow = db
    .prepare(`
      SELECT
        MIN(substr(occurred_at, 1, 10)) AS first_gap,
        COUNT(*) AS count
      FROM transactions
      WHERE kind = 'transfer'
        AND flow_scope = 'unclassified'
    `)
    .get();
  const unlinkedWalletStart = unlinkedWalletRow?.first_gap
    ? String(unlinkedWalletRow.first_gap)
    : null;

  // With only Invest connected, explicitly identified CFD transfers cross
  // the measured portfolio boundary. With both accounts present they stay internal.
  const investOnly = accountActivity.filter(a => a.provider === "trading212").length === 1;
  const unclassifiedPerformanceRows = db
    .prepare(`
      SELECT
        t.provider,
        t.occurred_at,
        t.raw_json,
        ${ACCOUNT_FLOW_GAP} AS account_gap,
        (${PORTFOLIO_FLOW_GAP} OR (${investOnly ? 1 : 0} = 1 AND t.provider='trading212'
          AND t.kind='transfer' AND t.flow_scope='internal' AND t.category='internal_transfer:cfd'
          AND ${ACCOUNT_FLOW_GAP})) AS portfolio_gap
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE a.type IN ('brokerage', 'crypto', 'p2p')
        AND (${PORTFOLIO_FLOW_GAP} OR ${ACCOUNT_FLOW_GAP})
      ORDER BY t.occurred_at ASC
    `)
    .all();

  const performanceGapByProvider = new Map<string, string>();
  for (const account of accountActivity) {
    if (account.capitalHistoryComplete || account.startDate === null) continue;
    const current = performanceGapByProvider.get(account.provider);
    if (!current || account.startDate < current) {
      performanceGapByProvider.set(account.provider, account.startDate);
    }
  }
  // A transfer with known book value can determine the sending account's
  // capital even when the recipient is still missing from the portfolio.
  let firstPerformanceGap = [...performanceGapByProvider.values()].sort()[0] ?? null;
  for (const row of unclassifiedPerformanceRows) {
    const provider = String(row.provider);
    const date = transactionAccountingDate(row);
    if (row.portfolio_gap && (!firstPerformanceGap || date < firstPerformanceGap)) {
      firstPerformanceGap = date;
    }
    const current = performanceGapByProvider.get(provider);
    if (row.account_gap && (!current || date < current)) {
      performanceGapByProvider.set(provider, date);
    }
  }

  const flowRows = db
    .prepare(`
      SELECT
        t.occurred_at,
        t.raw_json,
        t.provider,
        t.kind,
        t.category,
        t.flow_scope,
        t.amount_czk,
        t.transfer_value_czk
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE a.type IN ('brokerage', 'crypto', 'p2p')
        AND (
          (
            ${VALID_CZK}
            AND (
              (
                t.kind IN ('deposit', 'withdrawal')
                AND (
                  t.flow_scope = 'external'
                  OR (
                    t.flow_scope = 'legacy'
                    AND t.provider IN ('kraken', 'investown', 'mintos')
                  )
                )
              )
              OR (
                t.kind = 'income'
                AND t.category IN (
                  'card_cashback',
                  'external_reward',
                  'referral_reward',
                  'campaign_reward'
                )
                AND (
                  t.flow_scope = 'external'
                  OR t.provider IN ('investown', 'mintos')
                )
              )
            )
          )
          OR (
            t.kind = 'transfer' AND (
              ${VALID_TRANSFER_CZK} OR (
                t.transfer_value_czk IS NULL AND ${VALID_CZK}
                AND t.provider = 'trading212' AND t.flow_scope = 'internal'
                AND t.category IN ('internal_transfer', 'internal_transfer:cfd')
              )
            )
          )
        )
      ORDER BY t.occurred_at ASC
    `)
    .all();

  const providers = new Set(accountActivity.filter(account => account.startDate).map(account => account.provider));
  const latestByAccount = new Map<
    string,
    { provider: string; valueCzk: number }
  >();
  const latestCandidateByAccount = new Map<
    string,
    { provider: string; valueCzk: number; partial: boolean }
  >();
  const snapshotsByDate = new Map<
    string,
    Array<{
      accountId: string;
      provider: string;
      valueCzk: number;
      partial: boolean;
      usable: boolean;
    }>
  >();

  for (const row of snapshotRows) {
    const date = String(row.recorded_at).slice(0, 10);
    const provider = String(row.provider);
    providers.add(provider);
    const list = snapshotsByDate.get(date) ?? [];
    const evidence = snapshotEvidence(row, provider);
    list.push({
      accountId: String(row.account_id),
      provider,
      valueCzk: num(row.total_value_czk),
      partial: evidence.partial,
      usable: evidence.usable,
    });
    snapshotsByDate.set(date, list);
  }

  for (const row of flowRows) {
    providers.add(String(row.provider));
  }

  const flows = flowRows.map((row) => {
    const kind = String(row.kind);
    const category = String(row.category || "");
    const isReward =
      kind === "income" && isExternalRewardCategory(category);
    const ownContributionDelta = ownerCapitalDelta(
      String(row.provider),
      kind,
      num(row.amount_czk),
    );
    const rewardDelta = isReward ? num(row.amount_czk) : 0;
    const transferDelta = kind === "transfer"
      ? num(row.transfer_value_czk ?? row.amount_czk) : 0;
    const portfolioTransferDelta = investOnly && row.provider === "trading212" &&
      row.flow_scope === "internal" && row.category === "internal_transfer:cfd"
      ? transferDelta : 0;

    return {
      date: transactionAccountingDate(row),
      provider: String(row.provider),
      ownContributionDelta,
      rewardDelta,
      transferDelta,
      portfolioTransferDelta,
    };
  });

  flows.sort((left, right) =>
    left.date.localeCompare(right.date) ||
    left.provider.localeCompare(right.provider),
  );

  const cashFlows: PortfolioCashFlowPoint[] = buildDailyContributionLedger(flows,firstPerformanceGap);
  const sortedProviders = [...providers].sort();
  const activityByProvider = indexHistoryAccounts(accountActivity);

  const contributionByProvider = new Map<string, number>();
  const rewardsByProvider = new Map<string, number>();
  const transferAttributionByProvider = new Map<string, number>();
  let totalPortfolioTransfers = 0;
  let totalOwnContribution = 0;
  let totalExternalRewards = 0;
  const points: PortfolioHistoryPoint[] = [];
  let flowIndex = 0;

  for (const date of [...snapshotsByDate.keys()].sort()) {
    while (flowIndex < flows.length && flows[flowIndex].date <= date) {
      const flow = flows[flowIndex];
      contributionByProvider.set(
        flow.provider,
        (contributionByProvider.get(flow.provider) ?? 0) +
          flow.ownContributionDelta,
      );
      rewardsByProvider.set(
        flow.provider,
        (rewardsByProvider.get(flow.provider) ?? 0) + flow.rewardDelta,
      );
      transferAttributionByProvider.set(
        flow.provider,
        (transferAttributionByProvider.get(flow.provider) ?? 0) +
          flow.transferDelta,
      );
      totalPortfolioTransfers += flow.portfolioTransferDelta;
      totalOwnContribution += flow.ownContributionDelta;
      totalExternalRewards += flow.rewardDelta;
      flowIndex += 1;
    }

    // Only statement balances are piecewise constant between ledger dates.
    // A prior market value cannot be compared to today's new capital.
    for (const [id, item] of latestCandidateByAccount) {
      if (item.provider !== "investown" && item.provider !== "mintos") {
        latestCandidateByAccount.delete(id);
        latestByAccount.delete(id);
      }
    }
    for (const item of snapshotsByDate.get(date) ?? []) {
      if (!item.usable) {
        latestCandidateByAccount.delete(item.accountId);
        latestByAccount.delete(item.accountId);
        continue;
      }
      latestCandidateByAccount.set(item.accountId, {
        provider: item.provider,
        valueCzk: item.valueCzk,
        partial: item.partial,
      });
      if (item.partial) {
        // A partial snapshot is an explicit coverage gap, not a date that can
        // be skipped. Remove the account until a later complete snapshot
        // arrives so the SVG path breaks instead of drawing a fake straight
        // interpolation across an unknown historical interval.
        latestByAccount.delete(item.accountId);
        continue;
      }

      latestByAccount.set(item.accountId, {
        provider: item.provider,
        valueCzk: item.valueCzk,
      });
    }

    const providerValues = new Map<string, number>();
    for (const account of latestByAccount.values()) {
      providerValues.set(
        account.provider,
        (providerValues.get(account.provider) ?? 0) + account.valueCzk,
      );
    }
    const candidateValues = new Map<string, number>();
    for (const account of latestCandidateByAccount.values()) {
      candidateValues.set(
        account.provider,
        (candidateValues.get(account.provider) ?? 0) + account.valueCzk,
      );
    }

    const providerMetrics: Record<string, PortfolioHistoryMetric> = {};
    let totalValue = 0;
    let provisionalTotal = 0;
    let allProvidersValuedOrEstimated = true;
    const knownProviders: string[] = [];
    const missingProviders: string[] = [];

    for (const provider of sortedProviders) {
      const {providerShouldExist,providerComplete,candidateCovered}=historyProviderCoverage(
        activityByProvider.get(provider) ?? [],date,latestByAccount,latestCandidateByAccount,
      );
      const value =
        providerComplete && providerValues.has(provider)
          ? providerValues.get(provider) ?? 0
          : null;
      const provisionalValue = value === null && candidateCovered &&
        candidateValues.has(provider) ? candidateValues.get(provider)! : null;
      const contributed = contributionByProvider.get(provider) ?? 0;
      const externalRewards = rewardsByProvider.get(provider) ?? 0;
      const transferAttribution =
        transferAttributionByProvider.get(provider) ?? 0;
      const capitalAttributed =
        contributed + externalRewards + transferAttribution;
      const providerPerformanceGap = performanceGapByProvider.get(provider);
      const providerPerformanceComplete =
        !providerPerformanceGap || date < providerPerformanceGap;
      providerMetrics[provider] = {
        ...historyMetric(
          value,
          contributed,
          externalRewards,
          capitalAttributed,
          providerPerformanceComplete,
        ),
        estimatedValueCzk: provisionalValue,
      };

      if (!providerShouldExist) continue;
      if (value !== null) provisionalTotal += value;
      else if (provisionalValue !== null) provisionalTotal += provisionalValue;
      else allProvidersValuedOrEstimated = false;
      if (value === null) {
        missingProviders.push(provider);
      } else {
        knownProviders.push(provider);
        totalValue += value;
      }
    }

    const hasUnlinkedWalletGap =
      unlinkedWalletStart !== null && unlinkedWalletStart <= date;
    if (hasUnlinkedWalletGap) {
      missingProviders.push("unlinked-wallet");
      allProvidersValuedOrEstimated = false;
    }

    const complete =
      missingProviders.length === 0 && knownProviders.length > 0;

    points.push({
      date,
      // Never present a partial sum of providers as the user's historical
      // total portfolio value. Until every provider known to be active on the
      // date has a valuation source, total value / P&L / return stay unknown.
      total: {
        ...historyMetric(
          complete ? totalValue : null,
          totalOwnContribution,
          totalExternalRewards,
          totalOwnContribution + totalExternalRewards + totalPortfolioTransfers,
          !firstPerformanceGap || date < firstPerformanceGap,
        ),
        estimatedValueCzk: !complete && allProvidersValuedOrEstimated &&
          knownProviders.length + missingProviders.length > 0
          ? provisionalTotal : null,
      },
      providers: providerMetrics,
      coverage: {
        complete,
        performanceComplete:
          !firstPerformanceGap || date < firstPerformanceGap,
        knownProviders,
        missingProviders,
      },
    });
  }

  const completePoints = points.filter((point) => point.coverage.complete);
  const coverageStatus: "complete" | "partial" | "insufficient" =
    completePoints.length === points.length && points.length > 0
      ? "complete"
      : completePoints.length > 0
        ? "partial"
        : "insufficient";

  return {
    providers: sortedProviders,
    points,
    cashFlows,
    coverage: {
      completePointCount: completePoints.length,
      totalPointCount: points.length,
      firstCompleteDate: completePoints[0]?.date ?? null,
      latestCompleteDate: completePoints.at(-1)?.date ?? null,
      status: coverageStatus,
    },
  };
}


const cachedPortfolioChart = createRevisionReadCache(getPortfolioHistoryChartData);

/** Chart-only consumers must not build the separate ledger/coverage report. */
export function getPortfolioHistoryChart() {
  return cachedPortfolioChart(getDb(),new Date().toISOString().slice(0,10));
}

/** Strict comparison endpoints require a same-date verified snapshot for
 * every investment account. This is intentionally more restrictive than
 * the ordinary chart's carried-forward valuation. */
export function getBenchmarkEvidence(asOf:string){
  const db=getDb();
  db.exec("SAVEPOINT benchmark_evidence");
  try{
    const chart=getPortfolioHistoryChartData(db);
    const accounts=num(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE type IN ('brokerage','crypto','p2p')").get()?.n);
    const investOnly = num(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider='trading212' AND type IN ('brokerage','crypto','p2p')").get()?.n) === 1;
    const dates=new Set(db.prepare(`
      SELECT substr(s.recorded_at,1,10) AS date
      FROM snapshots s JOIN accounts a ON a.id=s.account_id
      WHERE a.type IN ('brokerage','crypto','p2p') AND substr(s.recorded_at,1,10)< ?
      GROUP BY substr(s.recorded_at,1,10)
      HAVING COUNT(DISTINCT s.account_id)=? AND SUM(CASE WHEN COALESCE(s.quality,'verified')!='verified' OR s.total_value_czk IS NULL THEN 1 ELSE 0 END)=0
    `).all(asOf,accounts).map(row=>String(row.date)));
    const valuations=chart.points.filter(p=>p.date<asOf&&dates.has(p.date)&&p.coverage.complete&&p.coverage.performanceComplete===true&&p.total.valueCzk!==null)
      .map(p=>({date:p.date,valueCzk:p.total.valueCzk!}));
    const rows=db.prepare(`
      SELECT t.provider,t.kind,t.category,t.flow_scope,t.amount_czk,t.transfer_value_czk,t.occurred_at,t.raw_json
      FROM transactions t JOIN accounts a ON a.id=t.account_id
      WHERE a.type IN ('brokerage','crypto','p2p') AND (
        t.kind IN ('deposit','withdrawal','adjustment','transfer') OR
        (t.kind='income' AND t.category IN ('card_cashback','external_reward','referral_reward','campaign_reward'))
      )
    `).all();
    const flows:{date:string;amountCzk:number}[]=[];
    const gapDates:string[]=[];
    for(const row of rows){
      const date=transactionAccountingDate(row),kind=String(row.kind),provider=String(row.provider),scope=String(row.flow_scope||"");
      if(kind==="transfer"&&scope==="internal"){
        if(investOnly && provider==="trading212" && row.category==="internal_transfer:cfd"){
          const amount = row.transfer_value_czk ?? row.amount_czk;
          if(typeof amount==="number" && Number.isFinite(amount))flows.push({date, amountCzk: amount});
          else gapDates.push(date);
        }
        continue;
      }
      if((kind==="deposit"||kind==="withdrawal")&&scope==="internal")continue;
      const reward=kind==="income"&&isExternalRewardCategory(String(row.category||""))&&(scope==="external"||provider==="investown"||provider==="mintos");
      const own=(kind==="deposit"||kind==="withdrawal")&&(scope==="external"||(scope==="legacy"&&["kraken","investown","mintos"].includes(provider)));
      if(!reward&&!own){
        // Internal adjustments are not necessarily investor flows. All other
        // unsupported classifications block the comparison instead of guessing.
        if(kind==="adjustment"&&scope==="internal")continue;
        gapDates.push(date);continue;
      }
      if(row.amount_czk===null||!Number.isFinite(Number(row.amount_czk))){gapDates.push(date);continue;}
      flows.push({date,amountCzk:reward?Number(row.amount_czk):ownerCapitalDelta(provider,kind,Number(row.amount_czk))});
    }
    db.exec("RELEASE benchmark_evidence");
    return {valuations,flows,gapDates,accounts};
  }catch(error){
    db.exec("ROLLBACK TO benchmark_evidence");db.exec("RELEASE benchmark_evidence");throw error;
  }
}

export function getDashboardData(options: {
  includePortfolioSeries?: boolean;
  includeRecentTransactions?: boolean;
} = {}) {
  const db = getDb();

  const totals =
    db.prepare(`
      SELECT
        COALESCE(SUM(total_value_czk), 0) AS net_worth,
        COALESCE(SUM(invested_value_czk), 0) AS invested,
        COALESCE(SUM(unrealized_pnl_czk), 0) AS unrealized_pnl,
        COALESCE(SUM(
          CASE
            WHEN type IN ('brokerage', 'crypto', 'p2p')
              AND unrealized_pnl_status NOT IN ('available', 'not_applicable')
            THEN 1 ELSE 0
          END
        ), 0) AS unavailable_unrealized_pnl,
        COALESCE(SUM(cash_value_czk), 0) AS cash,
        COALESCE(SUM(unclassified_value_czk), 0) AS unclassified
      FROM accounts
    `).get() ?? {};

  const accounts = db
    .prepare(`
      SELECT
        id, provider, name, type, currency, total_value_czk,
        unclassified_value_czk, reconciliation_difference,
        reconciliation_status, updated_at, raw_json
      FROM accounts
      WHERE total_value_czk != 0 OR provider != 'manual'
      ORDER BY total_value_czk DESC
    `)
    .all()
    .map((row) => ({
      id: String(row.id),
      provider: String(row.provider),
      name: String(row.name),
      type: String(row.type),
      currency: String(row.currency),
      valueCzk: num(row.total_value_czk),
      unclassifiedValueCzk: num(row.unclassified_value_czk),
      reconciliationDifferenceCzk: num(row.reconciliation_difference),
      reconciliationStatus: String(row.reconciliation_status || "unknown"),
      updatedAt: String(row.updated_at),
      dataFreshness: accountDataFreshness(row),
      valuationComplete: hasCompleteAccountValuation(String(row.provider), row.raw_json),
    }));

  const holdings = db
    .prepare(`
      SELECT
        h.id,
        h.asset_id,
        h.account_id,
        a.symbol,
        a.name,
        a.asset_class,
        h.quantity,
        h.market_value_czk,
        h.unrealized_pnl_czk,
        ac.name AS account_name,
        ac.provider
      FROM holdings h
      JOIN assets a ON a.id = h.asset_id
      JOIN accounts ac ON ac.id = h.account_id
      ORDER BY h.market_value_czk DESC
    `)
    .all()
    .map((row) => ({
      id: String(row.id),
      assetId: String(row.asset_id),
      accountId: String(row.account_id),
      symbol: String(row.symbol),
      name: String(row.name),
      assetClass: String(row.asset_class),
      quantity: num(row.quantity),
      valueCzk: num(row.market_value_czk),
      pnlCzk:
        row.unrealized_pnl_czk === null ? null : num(row.unrealized_pnl_czk),
      accountName: String(row.account_name),
      provider: String(row.provider),
    }));

  const recentTransactions = options.includeRecentTransactions === false ? [] : db
    .prepare(`
      SELECT
        t.id,
        t.kind,
        t.occurred_at,
        t.currency,
        t.amount,
        t.amount_czk,
        t.note,
        t.category,
        t.source_label,
        t.flow_scope,
        t.transfer_value_czk,
        ac.name AS account_name,
        COALESCE(a.symbol, '') AS symbol
      FROM transactions t
      JOIN accounts ac ON ac.id = t.account_id
      LEFT JOIN assets a ON a.id = t.asset_id
      ORDER BY t.occurred_at DESC
      LIMIT 12
    `)
    .all()
    .map((row) => ({
      id: String(row.id),
      kind: String(row.kind),
      occurredAt: String(row.occurred_at),
      currency: String(row.currency),
      amount: num(row.amount),
      amountCzk: row.amount_czk === null ? null : num(row.amount_czk),
      note: row.note ? String(row.note) : null,
      category: row.category ? String(row.category) : null,
      sourceLabel: row.source_label ? String(row.source_label) : null,
      flowScope: String(row.flow_scope || "legacy"),
      transferValueCzk:
        row.transfer_value_czk === null || row.transfer_value_czk === undefined
          ? null
          : num(row.transfer_value_czk),
      accountName: String(row.account_name),
      symbol: String(row.symbol || ""),
    }));

  // AI export still requests the legacy 730-point series by default.
  // Interactive chart consumers already build their own richer timeline.
  const portfolioSeries = options.includePortfolioSeries === false
    ? [] : getCombinedSnapshotSeries(getPortfolioHistoryChart()).slice(-730);

  const allocationMap = new Map<string, number>();
  for (const holding of holdings) {
    allocationMap.set(
      holding.assetClass,
      (allocationMap.get(holding.assetClass) ?? 0) + holding.valueCzk,
    );
  }

  // Current holdings already contain Kraken fiat balances as asset_class=cash.
  // Add account-level values only where they are not represented by holdings.
  const brokerageCashRow = db
    .prepare(
      "SELECT COALESCE(SUM(cash_value_czk), 0) AS total FROM accounts WHERE type = 'brokerage'",
    )
    .get();
  const brokerageCash = num(brokerageCashRow?.total);
  if (brokerageCash) {
    allocationMap.set(
      "cash",
      (allocationMap.get("cash") ?? 0) + brokerageCash,
    );
  }

  // P2P accounts can expose project-level holdings (Investown) or only
  // an account total (Mintos). Add only the account value that is not already
  // represented by holdings of any asset class, otherwise allocation would double count it.
  const p2pResidual = getP2pAllocationResidual(db);

  if (p2pResidual) {
    allocationMap.set(
      "p2p",
      (allocationMap.get("p2p") ?? 0) + p2pResidual,
    );
  }

  const unclassifiedValue = num(totals.unclassified);
  if (Math.abs(unclassifiedValue) > 0.01) {
    allocationMap.set(
      "unclassified",
      (allocationMap.get("unclassified") ?? 0) + unclassifiedValue,
    );
  }

  const standaloneCashRow = db
    .prepare(
      "SELECT COALESCE(SUM(total_value_czk), 0) AS total FROM accounts " +
        "WHERE type = 'cash' " +
        "AND NOT (provider = 'manual' AND external_id = 'main')",
    )
    .get();
  const standaloneCash = Math.max(0, num(standaloneCashRow?.total));
  if (standaloneCash) {
    allocationMap.set(
      "cash",
      (allocationMap.get("cash") ?? 0) + standaloneCash,
    );
  }

  const manualAssetRow = db
    .prepare(
      "SELECT COALESCE(SUM(total_value_czk), 0) AS total FROM accounts WHERE provider = 'manual' AND type = 'asset' AND external_id LIKE 'balance:%'",
    )
    .get();
  const manualAssets = Math.max(0, num(manualAssetRow?.total));
  if (manualAssets) {
    allocationMap.set(
      "other",
      (allocationMap.get("other") ?? 0) + manualAssets,
    );
  }

  const allocation = [...allocationMap.entries()]
    .map(([label, valueCzk]) => ({ label, valueCzk }))
    .sort((a, b) => b.valueCzk - a.valueCzk);

  return {
    summary: {
      netWorthCzk: num(totals.net_worth),
      valuationComplete: accounts.every(account => account.valuationComplete),
      incompleteValuationCount: accounts.filter(account => !account.valuationComplete).length,
      investedCzk: num(totals.invested),
      unrealizedPnlCzk:
        num(totals.unavailable_unrealized_pnl) > 0
          ? null
          : num(totals.unrealized_pnl),
      cashCzk: num(totals.cash),
      unclassifiedCzk: num(totals.unclassified),
    },
    accounts,
    holdings,
    recentTransactions,
    portfolioSeries,
    allocation,
    connections: listConnections(),
  };
}

function mapTransactionRow(row: Record<string, unknown>) {
  return ({
      id: String(row.id),
      provider: String(row.provider),
      externalId: String(row.external_id),
      kind: String(row.kind),
      occurredAt: String(row.occurred_at),
      currency: String(row.currency),
      amount: num(row.amount),
      amountCzk: row.amount_czk === null ? null : num(row.amount_czk),
      quantity: row.quantity === null ? null : num(row.quantity),
      price: row.price === null ? null : num(row.price),
      fee: row.fee === null ? null : num(row.fee),
      note: row.note ? String(row.note) : null,
      category: row.category ? String(row.category) : null,
      sourceLabel: row.source_label ? String(row.source_label) : null,
      flowScope: String(row.flow_scope || "legacy"),
      transferValueCzk:
        row.transfer_value_czk === null || row.transfer_value_czk === undefined
          ? null
          : num(row.transfer_value_czk),
      accountName: String(row.account_name),
      symbol: String(row.symbol || ""),
      assetName: String(row.asset_name || ""),
    });
}

export function getTransactions(limit = 500) {
  return getDb()
    .prepare(`
      SELECT
        t.id,
        t.provider,
        t.external_id,
        t.kind,
        t.occurred_at,
        t.currency,
        t.amount,
        t.amount_czk,
        t.quantity,
        t.price,
        t.fee,
        t.note,
        t.category,
        t.source_label,
        t.flow_scope,
        t.transfer_value_czk,
        ac.name AS account_name,
        COALESCE(a.symbol, '') AS symbol,
        COALESCE(a.name, '') AS asset_name
      FROM transactions t
      JOIN accounts ac ON ac.id = t.account_id
      LEFT JOIN assets a ON a.id = t.asset_id
      ORDER BY t.occurred_at DESC, t.id ASC
      LIMIT ?
    `)
    .all(limit)
    .map(mapTransactionRow);
}

export function getTransactionsPage(raw: Record<string, string | string[] | undefined>) {
  const page = readTransactionPage(getDb(), raw);
  return { ...page, rows: page.rows.map(mapTransactionRow) };
}

export function getAccounts() {
  return getDb()
    .prepare(`
      SELECT
        id, provider, external_id, name, type, currency,
        cash_value_czk, invested_value_czk, total_value_czk,
        realized_pnl_czk, unrealized_pnl_czk, updated_at, raw_json
      FROM accounts
      ORDER BY total_value_czk DESC, name ASC
    `)
    .all()
    .map((row) => ({
      id: String(row.id),
      provider: String(row.provider),
      externalId: String(row.external_id),
      name: String(row.name),
      type: String(row.type),
      currency: String(row.currency),
      cashValueCzk: num(row.cash_value_czk),
      investedValueCzk: num(row.invested_value_czk),
      totalValueCzk: num(row.total_value_czk),
      realizedPnlCzk: num(row.realized_pnl_czk),
      unrealizedPnlCzk: num(row.unrealized_pnl_czk),
      updatedAt: String(row.updated_at),
      dataFreshness: accountDataFreshness(row),
      valuationComplete: hasCompleteAccountValuation(String(row.provider), row.raw_json),
    }));
}

export function getHoldings() {
  return getDashboardData().holdings;
}


export interface CashFlowMonth {
  month: string;
  incomeCzk: number;
  giftsCzk: number;
  expensesCzk: number;
  interestCzk: number;
  cashbackCzk: number;
  netCzk: number;
  savingsRate: number | null;
}

export function getCashFlowData(months = 18, options: {includeLabels?: boolean; beforeMonth?: string} = {}) {
  if(options.beforeMonth!==undefined&&(!/^\d{4}-(0[1-9]|1[0-2])$/.test(options.beforeMonth)||options.includeLabels!==false))throw new RangeError("Invalid cash flow month scope");
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT provider, kind, occurred_at, amount_czk, category
      FROM transactions
      WHERE amount_czk IS NOT NULL
        AND COALESCE(raw_json, '') NOT LIKE '%"enrichmentOnly":true%'
        AND (
          (
            provider = 'manual'
            AND kind IN ('income', 'gift', 'expense', 'interest', 'fee')
          )
          OR (
            provider = 'trading212'
            AND (
              category LIKE 'card_spend:%'
              OR category LIKE 'card_refund:%'
              OR category IN ('card_cashback', 'card_fee')
            )
          )
        )
      ORDER BY occurred_at ASC
    `)
    .all();

  const byMonth = new Map<string, CashFlowMonth>();

  for (const row of rows) {
    const occurredAt = String(row.occurred_at);
    const month = occurredAt.slice(0, 7);
    if (!month || (options.beforeMonth!==undefined && month>=options.beforeMonth)) continue;

    const item =
      byMonth.get(month) ??
      {
        month,
        incomeCzk: 0,
        giftsCzk: 0,
        expensesCzk: 0,
        interestCzk: 0,
        cashbackCzk: 0,
        netCzk: 0,
        savingsRate: null,
      };

    const provider = String(row.provider);
    const kind = String(row.kind);
    const category = String(row.category || "");
    const amount = num(row.amount_czk);

    if (provider === "trading212") {
      if (category.startsWith("card_spend:")) {
        item.expensesCzk += Math.abs(amount);
      } else if (category.startsWith("card_refund:")) {
        item.expensesCzk -= Math.abs(amount);
      } else if (category === "card_cashback") {
        // Refunds can reverse previously awarded cashback. Preserve the sign
        // so FinanceOS reports net cashback actually retained.
        item.cashbackCzk += amount;
      } else if (category === "card_fee") {
        item.expensesCzk += Math.abs(amount);
      }
    } else {
      const signedProvider =
        provider === "investown" || provider === "mintos";
      if (kind === "income") {
        item.incomeCzk += signedProvider ? amount : Math.max(0, amount);
      }
      if (kind === "gift") item.giftsCzk += Math.max(0, amount);
      if (kind === "interest") {
        item.interestCzk += signedProvider ? amount : Math.max(0, amount);
      }
      if (kind === "expense" || kind === "fee") {
        item.expensesCzk +=
          signedProvider && kind === "fee"
            ? -amount
            : Math.abs(amount);
      }
    }

    byMonth.set(month, item);
  }

  const allMonths = [...byMonth.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-Math.max(1, months))
    .map((item) => {
      const grossIncome =
        item.incomeCzk + item.giftsCzk + item.interestCzk + item.cashbackCzk;
      const netCzk = grossIncome - item.expensesCzk;
      return {
        ...item,
        netCzk,
        savingsRate: grossIncome > 0 ? (netCzk / grossIncome) * 100 : null,
      };
    });

  const totals = allMonths.reduce(
    (acc, item) => {
      acc.incomeCzk += item.incomeCzk;
      acc.giftsCzk += item.giftsCzk;
      acc.expensesCzk += item.expensesCzk;
      acc.interestCzk += item.interestCzk;
      acc.cashbackCzk += item.cashbackCzk;
      acc.netCzk += item.netCzk;
      return acc;
    },
    {
      incomeCzk: 0,
      giftsCzk: 0,
      expensesCzk: 0,
      interestCzk: 0,
      cashbackCzk: 0,
      netCzk: 0,
    },
  );

  const categoryRows = options.includeLabels === false ? [] : db
    .prepare(`
      SELECT
        COALESCE(NULLIF(category, ''), 'Uncategorized') AS category,
        kind,
        SUM(ABS(amount_czk)) AS total
      FROM transactions
      WHERE amount_czk IS NOT NULL
        AND (
          (
            provider = 'manual'
            AND kind IN ('income', 'gift', 'expense', 'interest', 'fee')
          )
          OR (
            provider = 'trading212'
            AND (
              category LIKE 'card_spend:%'
              OR category LIKE 'card_refund:%'
              OR category IN ('card_cashback', 'card_fee')
            )
          )
        )
      GROUP BY category, kind
      ORDER BY total DESC
    `)
    .all()
    .map((row) => {
      const category = String(row.category);
      const prettyCategory = category.startsWith("card_spend:")
        ? "Card · " +
          category
            .slice("card_spend:".length)
            .replace(/_/g, " ")
        : category.startsWith("card_refund:")
          ? "Card refund · " +
            category
              .slice("card_refund:".length)
              .replace(/_/g, " ")
          : category === "card_cashback"
            ? "Trading 212 card cashback"
            : category === "card_fee"
              ? "Trading 212 card fee"
              : category;
      return {
        category: prettyCategory,
        kind: String(row.kind),
        totalCzk: num(row.total),
      };
    });

  const sourceRows = options.includeLabels === false ? [] : db
    .prepare(`
      SELECT
        CASE
          WHEN provider = 'trading212' AND category = 'card_cashback'
            THEN 'Trading 212 cashback'
          ELSE COALESCE(NULLIF(source_label, ''), 'Unspecified')
        END AS source,
        SUM(CASE
          WHEN provider = 'trading212' AND category = 'card_cashback'
            THEN amount_czk
          WHEN provider = 'manual' AND kind IN ('income', 'gift', 'interest')
            THEN ABS(amount_czk)
          ELSE 0
        END) AS total
      FROM transactions
      WHERE amount_czk IS NOT NULL
        AND (
          provider = 'manual'
          OR (provider = 'trading212' AND category = 'card_cashback')
        )
      GROUP BY source
      HAVING total > 0
      ORDER BY total DESC
      LIMIT 20
    `)
    .all()
    .map((row) => ({
      source: String(row.source),
      totalCzk: num(row.total),
    }));

  const grossIncome =
    totals.incomeCzk +
    totals.giftsCzk +
    totals.interestCzk +
    totals.cashbackCzk;

  return {
    months: allMonths,
    totals: {
      ...totals,
      grossIncomeCzk: grossIncome,
      savingsRate:
        grossIncome > 0 ? (totals.netCzk / grossIncome) * 100 : null,
    },
    categories: categoryRows,
    sources: sourceRows,
  };
}


function calculateAccountPerformanceRows(db:ReturnType<typeof getDb>,accounts:Record<string,unknown>[],now:Date,accountId?:string) {
  const accountFlows = readAccountPerformanceFlows(db,accountId);
  const trading212CapitalHistoryState = readTrading212CapitalHistoryState(db, accounts);
  return accounts.map((account) => {
    const id = String(account.id);
    const cashRows = accountFlows.cash.get(id) ?? [];
    const transferRows = accountFlows.transfers.get(id) ?? [];
    const unresolvedAccountFlowRow = accountFlows.gaps.get(id);

    let deposits = 0;
    let withdrawals = 0;
    let externalRewards = 0;
    let transferIn = 0;
    let transferOut = 0;
    const flows: DatedCashFlow[] = [];

    for (const row of cashRows) {
      const kind = String(row.kind);
      const signedAmount = num(row.amount_czk);
      const provider = String(account.provider);
      const capitalDelta = ownerCapitalDelta(provider, kind, signedAmount);
      const date = new Date(String(row.occurred_at));

      if (kind === "deposit") {
        deposits += capitalDelta;
        flows.push({ date, amount: -capitalDelta });
      } else if (kind === "withdrawal") {
        withdrawals += -capitalDelta;
        flows.push({ date, amount: -capitalDelta });
      } else if (
        kind === "income" &&
        isExternalRewardCategory(String(row.category || ""))
      ) {
        const signedReward = num(row.amount_czk);
        externalRewards += signedReward;
        // External rewards enter the account from outside the investor's own
        // capital. Treat them as an external cash flow so they do not inflate
        // investment P/L, Simple Return or XIRR.
        flows.push({ date, amount: -signedReward });
      }
    }

    for (const row of transferRows) {
      const explicitTransferValue =
        row.transfer_value_czk === null || row.transfer_value_czk === undefined
          ? null
          : num(row.transfer_value_czk);
      const value =
        explicitTransferValue !== null
          ? explicitTransferValue
          : String(row.provider) === "trading212" &&
              String(row.flow_scope || "") === "internal" &&
              (
                String(row.category || "") === "internal_transfer" ||
                String(row.category || "") === "internal_transfer:cfd"
              )
            ? num(row.amount_czk)
            : 0;
      const date = new Date(String(row.occurred_at));
      if (value > 0) {
        transferIn += value;
        flows.push({ date, amount: -value });
      }
      if (value < 0) {
        transferOut += Math.abs(value);
        flows.push({ date, amount: Math.abs(value) });
      }
    }

    const currentValue = num(account.total_value_czk);
    const valuationComplete = hasCompleteAccountValuation(String(account.provider), account.raw_json);
    const capitalHistoryComplete = hasCompleteAccountCapitalHistory(account, trading212CapitalHistoryState);
    const freshness = accountDataFreshness(account);
    const valueThroughDate = freshness.coverageThrough;
    const valueIsCurrent =
      freshness.status === "current" || freshness.status === "manual";
    if (currentValue > 0 && valueIsCurrent && valuationComplete) {
      flows.push({ date: now, amount: currentValue });
    }

    // "Čisté vklady" are external owner cash only. Internal transfers are
    // tracked separately because they may move capital between accounts
    // (for example Kraken -> Phantom or Trading 212 Invest <-> CFD), but they
    // must never change the net-deposit metric itself.
    const netContributed = deposits - withdrawals;
    const capitalAttributed =
      netContributed + transferIn - transferOut;
    const performanceExternalCapital =
      capitalAttributed + externalRewards;
    const unclassifiedFlowCount = num(unresolvedAccountFlowRow?.count);
    const knownUnclassifiedFlowCzk = num(
      unresolvedAccountFlowRow?.known_value_czk,
    );
    const accountPerformanceComplete =
      unclassifiedFlowCount === 0 && valuationComplete && capitalHistoryComplete;
    const estimatedProfit =
      accountPerformanceComplete && valueIsCurrent
        ? currentValue - performanceExternalCapital
        : null;
    const simpleReturn =
      accountPerformanceComplete &&
      estimatedProfit !== null &&
      performanceExternalCapital > 0
        ? (estimatedProfit / performanceExternalCapital) * 100
        : null;
    const xirr =
      accountPerformanceComplete && valueIsCurrent ? solveXirr(flows) : null;

    return {
      id,
      provider: String(account.provider),
      name: String(account.name),
      type: String(account.type),
      currentValueCzk: currentValue,
      depositsCzk: deposits,
      withdrawalsCzk: withdrawals,
      externalRewardsCzk: externalRewards,
      transferInCzk: transferIn,
      transferOutCzk: transferOut,
      netContributedCzk: netContributed,
      capitalAttributedCzk: capitalAttributed,
      performanceExternalCapitalCzk: performanceExternalCapital,
      estimatedProfitCzk: estimatedProfit,
      valueThroughDate,
      valueIsCurrent,
      valuationComplete,
      capitalHistoryComplete,
      dataFreshness: freshness,
      simpleReturnPct: simpleReturn,
      xirrPct: xirr === null ? null : xirr * 100,
      realizedPnlCzk: pnlValue(
        account.realized_pnl_czk,
        account.realized_pnl_status,
      ),
      unrealizedPnlCzk: pnlValue(
        account.unrealized_pnl_czk,
        account.unrealized_pnl_status,
      ),
      realizedPnlStatus: String(account.realized_pnl_status || "unknown"),
      unrealizedPnlStatus: String(account.unrealized_pnl_status || "unknown"),
      externalFlowCount: cashRows.length,
      performanceStatus: accountPerformanceComplete ? "complete" : "partial",
      unclassifiedFlowCount,
      knownUnclassifiedFlowCzk,
    };
  });
}

function readPortfolioCapitalRows(db: ReturnType<typeof getDb>, investOnly: boolean) {
  return db
    .prepare(`
      SELECT t.provider, t.kind, t.category, t.occurred_at, t.amount_czk, t.transfer_value_czk,
        CASE WHEN t.provider='investown' THEN t.raw_json END AS raw_json
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE a.type IN ('brokerage', 'crypto', 'p2p') AND (
        (${investOnly ? 1 : 0} = 1 AND t.kind = 'transfer' AND t.provider = 'trading212' AND t.flow_scope = 'internal'
          AND t.category = 'internal_transfer:cfd'
          AND (${VALID_TRANSFER_CZK} OR (t.transfer_value_czk IS NULL AND ${VALID_CZK})))
        OR (${VALID_CZK} AND (
          (
            t.kind IN ('deposit', 'withdrawal')
            AND (
              t.flow_scope = 'external'
              OR (
                t.flow_scope = 'legacy'
                AND t.provider IN ('kraken', 'investown', 'mintos')
              )
            )
          )
          OR (
            t.kind = 'income'
            AND t.category IN (
              'card_cashback',
              'external_reward',
              'referral_reward',
              'campaign_reward'
            )
            AND (
              t.flow_scope = 'external'
              OR t.provider IN ('investown', 'mintos')
            )
          )
        )))
      ORDER BY t.occurred_at ASC
    `)
    .all();
}

export function getPerformanceData() {
  const db = getDb();

  const accounts = db
    .prepare(`
      SELECT
        id, provider, name, type, total_value_czk,
        realized_pnl_czk, unrealized_pnl_czk,
        realized_pnl_status, unrealized_pnl_status, updated_at, raw_json
      FROM accounts
      WHERE type IN ('brokerage', 'crypto', 'p2p')
      ORDER BY total_value_czk DESC
    `)
    .all();

  const now = new Date();
  const accountRows = calculateAccountPerformanceRows(db,accounts,now);

  const totals = accountRows.reduce(
    (acc, account) => {
      acc.currentValueCzk += account.currentValueCzk;
      acc.depositsCzk += account.depositsCzk;
      acc.withdrawalsCzk += account.withdrawalsCzk;
      acc.externalRewardsCzk += account.externalRewardsCzk;
      if (!account.valueIsCurrent) acc.staleValuationCount += 1;
      if (!account.valuationComplete) acc.incompleteValuationCount += 1;
      if (!account.capitalHistoryComplete) acc.incompleteHistoryCount += 1;
      if (account.realizedPnlCzk === null) {
        acc.realizedPnlUnknown += 1;
      } else {
        acc.realizedPnlCzk += account.realizedPnlCzk;
      }
      if (account.unrealizedPnlCzk === null) {
        acc.unrealizedPnlUnknown += 1;
      } else {
        acc.unrealizedPnlCzk += account.unrealizedPnlCzk;
      }
      return acc;
    },
    {
      currentValueCzk: 0,
      depositsCzk: 0,
      withdrawalsCzk: 0,
      cardSpendCzk: 0,
      cardRefundsCzk: 0,
      externalRewardsCzk: 0,
      realizedPnlCzk: 0,
      unrealizedPnlCzk: 0,
      realizedPnlUnknown: 0,
      unrealizedPnlUnknown: 0,
      staleValuationCount: 0,
      incompleteValuationCount: 0,
      incompleteHistoryCount: 0,
    },
  );

  const realizedPnlCzk =
    totals.realizedPnlUnknown > 0 ? null : totals.realizedPnlCzk;
  const unrealizedPnlCzk =
    totals.unrealizedPnlUnknown > 0 ? null : totals.unrealizedPnlCzk;

  const investOnly = accounts.filter(a => a.provider === "trading212").length === 1;
  const portfolioGap = db
    .prepare(`
      SELECT
        COUNT(*) AS count,
        SUM(
          CASE
            WHEN t.kind = 'transfer'
              AND ${VALID_TRANSFER_CZK}
            THEN ABS(t.transfer_value_czk)
            WHEN t.kind IN ('deposit', 'withdrawal', 'adjustment')
              AND ${VALID_CZK}
            THEN ABS(t.amount_czk)
            ELSE 0
          END
        ) AS known_value_czk,
        SUM(CASE WHEN t.kind = 'transfer' THEN 1 ELSE 0 END) AS wallet_count,
        SUM(
          CASE
            WHEN t.kind = 'transfer'
              AND ${VALID_TRANSFER_CZK} AND t.transfer_value_czk < 0
            THEN ABS(t.transfer_value_czk)
            ELSE 0
          END
        ) AS known_wallet_book_value_out
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE a.type IN ('brokerage', 'crypto', 'p2p')
        AND (${PORTFOLIO_FLOW_GAP} OR (${investOnly ? 1 : 0} = 1 AND t.provider='trading212'
          AND t.kind='transfer' AND t.flow_scope='internal' AND t.category='internal_transfer:cfd'
          AND ${ACCOUNT_FLOW_GAP}))
    `)
    .get();
  const unclassifiedFlowCount = num(portfolioGap?.count);
  const knownUnclassifiedFlowCzk = num(portfolioGap?.known_value_czk);
  const unlinkedWalletTransferCount = num(portfolioGap?.wallet_count);
  const unlinkedWalletBookValueOutCzk = num(
    portfolioGap?.known_wallet_book_value_out,
  );
  const portfolioPerformanceComplete =
    unclassifiedFlowCount === 0 && totals.staleValuationCount === 0 &&
    totals.incompleteValuationCount === 0 && totals.incompleteHistoryCount === 0;

  let portfolioTransfersCzk = 0;
  const portfolioFlows: DatedCashFlow[] = readPortfolioCapitalRows(db, investOnly)
    .map((row) => {
      const kind = String(row.kind);
      if (kind === "transfer") {
        const amount = num(row.transfer_value_czk ?? row.amount_czk);
        portfolioTransfersCzk += amount;
        return { date: new Date(String(row.occurred_at)), amount: -amount };
      }
      const amountCzk = num(row.amount_czk);
      const capitalDelta = ownerCapitalDelta(
        String(row.provider),
        kind,
        amountCzk,
      );
      return {
        date: new Date(String(row.occurred_at)),
        amount:
          kind === "deposit" || kind === "withdrawal"
            ? -capitalDelta
            : -amountCzk,
      };
    });

  if (totals.currentValueCzk > 0) {
    portfolioFlows.push({ date: now, amount: totals.currentValueCzk });
  }

  const netContributedCzk = totals.depositsCzk - totals.withdrawalsCzk;
  const performanceExternalCapitalCzk =
    netContributedCzk + totals.externalRewardsCzk + portfolioTransfersCzk;
  const estimatedProfitCzk = portfolioPerformanceComplete
    ? totals.currentValueCzk - performanceExternalCapitalCzk
    : null;

  return {
    accounts: accountRows,
    totals: {
      currentValueCzk: totals.currentValueCzk,
      depositsCzk: totals.depositsCzk,
      withdrawalsCzk: totals.withdrawalsCzk,
      externalRewardsCzk: totals.externalRewardsCzk,
      realizedPnlCzk,
      unrealizedPnlCzk,
      netContributedCzk,
      performanceExternalCapitalCzk,
      portfolioTransfersCzk,
      estimatedProfitCzk,
      simpleReturnPct:
        portfolioPerformanceComplete &&
        estimatedProfitCzk !== null &&
        performanceExternalCapitalCzk > 0
          ? (estimatedProfitCzk / performanceExternalCapitalCzk) * 100
          : null,
      xirrPct: portfolioPerformanceComplete
        ? (() => {
            const value = solveXirr(portfolioFlows);
            return value === null ? null : value * 100;
          })()
        : null,
      externalFlowCount: portfolioFlows.length
        ? Math.max(0, portfolioFlows.length - 1)
        : 0,
      performanceStatus: portfolioPerformanceComplete ? "complete" : "partial",
      unclassifiedFlowCount,
      knownUnclassifiedFlowCzk,
      staleValuationCount: totals.staleValuationCount,
      incompleteValuationCount: totals.incompleteValuationCount,
      incompleteHistoryCount: totals.incompleteHistoryCount,
      unlinkedWalletTransferCount,
      unlinkedWalletBookValueOutCzk,
    },
  };
}


/** Request-local inputs can be reused by callers that already computed them.
 * Cash flow must cover at least the last three available months. Never cache
 * these inputs across requests or mutate the supplied analytics. */
export function getInsightsData(inputs: {
  dashboard?: ReturnType<typeof getDashboardData>;
  cashFlow?: Pick<ReturnType<typeof getCashFlowData>, "months">;
  performance?: ReturnType<typeof getPerformanceData>;
} = {}) {
  const dashboard = inputs.dashboard ?? getDashboardData({ includePortfolioSeries: false, includeRecentTransactions: false });
  const cashFlow = inputs.cashFlow ?? getCashFlowData(6);
  const performance = inputs.performance ?? getPerformanceData();
  const db = getDb();

  const holdings = [...dashboard.holdings].sort(
    (a, b) => b.valueCzk - a.valueCzk,
  );
  const investableTotal = holdings.reduce((sum, item) => sum + item.valueCzk, 0);
  const largestHolding = holdings[0] ?? null;
  const topThreeValue = holdings
    .slice(0, 3)
    .reduce((sum, item) => sum + item.valueCzk, 0);

  const providerTotals = new Map<string, number>();
  for (const account of dashboard.accounts) {
    providerTotals.set(
      account.provider,
      (providerTotals.get(account.provider) ?? 0) + account.valueCzk,
    );
  }
  const providerRanking = [...providerTotals.entries()]
    .map(([provider, valueCzk]) => ({
      provider,
      valueCzk,
      sharePct:
        dashboard.summary.netWorthCzk > 0
          ? (valueCzk / dashboard.summary.netWorthCzk) * 100
          : 0,
    }))
    .sort((a, b) => b.valueCzk - a.valueCzk);

  const assetClassRanking = dashboard.allocation.map((item) => ({
    ...item,
    sharePct:
      investableTotal > 0 ? (item.valueCzk / investableTotal) * 100 : 0,
  }));

  const transactionCountRow = db
    .prepare("SELECT COUNT(*) AS count FROM transactions")
    .get();
  const snapshotCountRow = db.prepare("SELECT COUNT(*) AS count FROM snapshots").get();

  const lastThreeMonths = cashFlow.months.slice(-3);
  const lastThreeGross = lastThreeMonths.reduce(
    (sum, item) =>
      sum +
      item.incomeCzk +
      item.giftsCzk +
      item.interestCzk +
      item.cashbackCzk,
    0,
  );
  const lastThreeNet = lastThreeMonths.reduce(
    (sum, item) => sum + item.netCzk,
    0,
  );
  const recentSavingsRate =
    lastThreeGross > 0 ? (lastThreeNet / lastThreeGross) * 100 : null;

  const warnings: Array<{
    id: string;
    severity: "info" | "warning" | "error";
    title: string;
    detail: string;
  }> = [];

  for (const connection of dashboard.connections) {
    if (connection.status === "error") {
      warnings.push({
        id: "connection-" + connection.provider,
        severity: "error",
        title: connection.label + " sync error",
        detail: connection.lastError || "Provider reported a synchronization error.",
      });
    }
  }

  for (const account of dashboard.accounts) {
    if (
      account.reconciliationStatus === "warning" &&
      Math.abs(account.reconciliationDifferenceCzk) > 0.01
    ) {
      warnings.push({
        id: "reconciliation-" + account.id,
        severity: "warning",
        title: "Nevysvětlená hodnota: " + account.name,
        detail:
          "Provider total se liší od známých pozic a hotovosti o " +
          Math.abs(account.reconciliationDifferenceCzk).toLocaleString("cs-CZ", {
            maximumFractionDigits: 0,
          }) +
          " Kč. FinanceOS rozdíl zachovává jako nezařazenou hodnotu místo hádání jeho původu.",
      });
    }
  }

  if (largestHolding && investableTotal > 0) {
    const share = (largestHolding.valueCzk / investableTotal) * 100;
    if (share >= 25) {
      warnings.push({
        id: "largest-holding",
        severity: "warning",
        title: "Velká koncentrace v jedné pozici",
        detail:
          largestHolding.symbol +
          " tvoří " +
          share.toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) +
          " % aktuálně naceněných investičních pozic.",
      });
    }
  }

  if (performance.totals.performanceStatus === "partial") {
    warnings.push({
      id: "portfolio-performance-partial",
      severity: "warning",
      title: "Performance obsahuje nedoložené cash flow",
      detail:
        "FinanceOS eviduje " +
        performance.totals.unclassifiedFlowCount +
        " investiční cash-flow záznamů s nedoloženou klasifikací nebo korunovou hodnotou. Celkový zisk a XIRR proto zůstávají prázdné.",
    });
  }

  for (const account of performance.accounts) {
    if (account.performanceStatus === "partial") {
      warnings.push({
        id: "flows-" + account.id,
        severity: "warning",
        title: "Neúplná performance historie: " + account.name,
        detail:
          "Účet má " +
          account.unclassifiedFlowCount +
          " nevyřešených cash-flow záznamů. FinanceOS proto nevydává odhad zisku ani XIRR za přesný.",
      });
    } else if (account.currentValueCzk > 0 && account.externalFlowCount === 0) {
      warnings.push({
        id: "flows-" + account.id,
        severity: "info",
        title: "Neúplná performance historie: " + account.name,
        detail:
          "FinanceOS zatím nevidí žádný vklad ani výběr, takže XIRR a zisk z cash-flow nelze spolehlivě vyhodnotit.",
      });
    }
  }

  if (
    dashboard.connections.length === 0 &&
    !dashboard.accounts.some(
      (a) => a.provider === "mintos" || a.provider === "investown",
    )
  ) {
    warnings.push({
      id: "no-connections",
      severity: "info",
      title: "Žádný live provider",
      detail:
        "Připoj Trading 212 nebo Kraken, případně importuj Mintos nebo Investown, aby dashboard začal používat reálná investiční data.",
    });
  }

  return {
    largestHolding:
      largestHolding && investableTotal > 0
        ? {
            ...largestHolding,
            sharePct: (largestHolding.valueCzk / investableTotal) * 100,
          }
        : null,
    topThreeSharePct:
      investableTotal > 0 ? (topThreeValue / investableTotal) * 100 : 0,
    riskHoldings: dashboard.holdings.map(h=>({assetId:h.assetId,symbol:h.symbol,name:h.name,valueCzk:h.valueCzk,provider:h.provider})),
    staleRiskAccounts: dashboard.accounts.filter(a=>a.dataFreshness.status==="stale"||a.dataFreshness.status==="unknown").length,
    providerRanking,
    assetClassRanking,
    recentSavingsRate,
    transactionCount: num(transactionCountRow?.count),
    snapshotCount: num(snapshotCountRow?.count),
    connectionCount: dashboard.connections.length,
    warnings,
  };
}



export function getAccountDetail(accountIdInput: string) {
  const db = getDb();
  const accountId = accountIdInput.trim();

  const account = db
    .prepare(`
      SELECT
        id, provider, external_id, name, type, currency,
        cash_value_czk, invested_value_czk, total_value_czk,
        realized_pnl_czk, unrealized_pnl_czk,
        realized_pnl_status, unrealized_pnl_status,
        unclassified_value_czk, reconciliation_difference,
        reconciliation_status, raw_json, updated_at
      FROM accounts
      WHERE id = ?
      LIMIT 1
    `)
    .get(accountId);

  if (!account) return null;

  const provider = String(account.provider);
  const freshness = accountDataFreshness(account);
  // Non-investment accounts were excluded by the original portfolio query.
  // Reuse the already loaded account, without running any portfolio-wide XIRR.
  const performance = ["brokerage","crypto","p2p"].includes(String(account.type))
    ? calculateAccountPerformanceRows(db,[account],new Date(),accountId)[0] ?? null
    : null;
  // A verified price does not establish the opening capital behind a return.
  // Reuse the current-performance assessment for historical account outputs.
  const capitalHistoryComplete = performance?.capitalHistoryComplete ??
    hasCompleteAccountCapitalHistory(account, readTrading212CapitalHistoryState(db, [account]));

  const holdings = db
    .prepare(`
      SELECT
        h.id, h.asset_id, h.quantity, h.average_price, h.current_price,
        h.currency, h.market_value, h.market_value_czk,
        h.unrealized_pnl, h.unrealized_pnl_czk, h.raw_json,
        a.symbol, a.name, a.asset_class
      FROM holdings h
      JOIN assets a ON a.id = h.asset_id
      WHERE h.account_id = ?
      ORDER BY h.market_value_czk DESC, a.symbol ASC
    `)
    .all(accountId)
    .map((row) => {
      const holdingRaw = parseRawObject(row.raw_json);
      const rawNumber = (key: string) => {
        const value = holdingRaw[key];
        return value === null || value === undefined ? null : num(value);
      };

      return {
        id: String(row.id),
        assetId: String(row.asset_id),
        symbol: String(row.symbol),
        name: String(row.name),
        assetClass: String(row.asset_class),
        quantity: num(row.quantity),
        averagePrice:
          row.average_price === null ? null : num(row.average_price),
        currentPrice:
          row.current_price === null ? null : num(row.current_price),
        currency: String(row.currency),
        marketValue: num(row.market_value),
        marketValueCzk: num(row.market_value_czk),
        unrealizedPnl:
          row.unrealized_pnl === null ? null : num(row.unrealized_pnl),
        unrealizedPnlCzk:
          row.unrealized_pnl_czk === null
            ? null
            : num(row.unrealized_pnl_czk),
        p2p:
          provider === "investown"
            ? {
                principalCzk: rawNumber("principal"),
                reservedOfferCzk: rawNumber("reservedOfferCzk"),
                investedPrincipalCzk: rawNumber("investedPrincipal"),
                returnedPrincipalCzk: rawNumber("returnedPrincipal"),
                receivedInterestCzk: rawNumber("receivedInterestCzk"),
                ordinaryYieldCzk: rawNumber("ordinaryYieldCzk"),
                bonusYieldCzk: rawNumber("bonusYieldCzk"),
                penaltyYieldCzk: rawNumber("penaltyYieldCzk"),
                otherYieldCzk: rawNumber("otherYieldCzk"),
                loanName:
                  typeof holdingRaw.loanName === "string"
                    ? holdingRaw.loanName
                    : null,
                projectUrl:
                  typeof holdingRaw.projectUrl === "string"
                    ? holdingRaw.projectUrl
                    : null,
                projectType:
                  typeof holdingRaw.projectType === "string"
                    ? holdingRaw.projectType
                    : null,
              }
            : null,
      };
    });

  const transactions = db
    .prepare(`
      SELECT
        t.id, t.provider, t.external_id, t.kind, t.occurred_at,
        t.currency, t.amount, t.amount_czk, t.quantity, t.price, t.fee,
        t.note, t.category, t.source_label, t.flow_scope,
        t.transfer_value_czk,
        COALESCE(a.symbol, '') AS symbol,
        COALESCE(a.name, '') AS asset_name
      FROM transactions t
      LEFT JOIN assets a ON a.id = t.asset_id
      WHERE t.account_id = ?
      ORDER BY t.occurred_at DESC
      LIMIT 1000
    `)
    .all(accountId)
    .map((row) => ({
      id: String(row.id),
      provider: String(row.provider),
      externalId: String(row.external_id),
      kind: String(row.kind),
      occurredAt: String(row.occurred_at),
      currency: String(row.currency),
      amount: num(row.amount),
      amountCzk: row.amount_czk === null ? null : num(row.amount_czk),
      quantity: row.quantity === null ? null : num(row.quantity),
      price: row.price === null ? null : num(row.price),
      fee: row.fee === null ? null : num(row.fee),
      note: row.note ? String(row.note) : null,
      category: row.category ? String(row.category) : null,
      sourceLabel: row.source_label ? String(row.source_label) : null,
      flowScope: String(row.flow_scope || "legacy"),
      transferValueCzk:
        row.transfer_value_czk === null || row.transfer_value_czk === undefined
          ? null
          : num(row.transfer_value_czk),
      accountName: String(account.name),
      symbol: String(row.symbol || ""),
      assetName: String(row.asset_name || ""),
    }));

  const transactionStats = db
    .prepare(`
      SELECT
        COUNT(*) AS count,
        MIN(occurred_at) AS first_at,
        MAX(occurred_at) AS last_at
      FROM transactions
      WHERE account_id = ?
    `)
    .get(accountId);

  const snapshotStats = db
    .prepare(`
      SELECT
        COUNT(*) AS count,
        MIN(recorded_at) AS first_at,
        MAX(recorded_at) AS last_at,
        SUM(CASE WHEN source = 'provider' THEN 1 ELSE 0 END) AS provider_count,
        SUM(CASE WHEN source = 'reconstructed' AND quality = 'reconstructed' THEN 1 ELSE 0 END) AS reconstructed_count,
        SUM(CASE WHEN quality = 'partial' THEN 1 ELSE 0 END) AS partial_count
      FROM snapshots
      WHERE account_id = ?
    `)
    .get(accountId);

  const kindRows = db
    .prepare(`
      SELECT kind, COUNT(*) AS count
      FROM transactions
      WHERE account_id = ?
      GROUP BY kind
      ORDER BY count DESC, kind ASC
    `)
    .all(accountId)
    .map((row) => ({
      kind: String(row.kind),
      count: num(row.count),
    }));

  const snapshotRows = db
    .prepare(`
      SELECT
        recorded_at, total_value_czk, cash_value_czk, invested_value_czk,
        source, quality, raw_json, ${laterActivitySql()} AS later_activity
      FROM snapshots s
      WHERE account_id = ?
      ORDER BY recorded_at ASC
    `)
    .all(accountId);

  const flowRows = db
    .prepare(`
      SELECT
        occurred_at, raw_json,
        provider, kind, category, flow_scope, amount_czk, transfer_value_czk
      FROM transactions t
      WHERE account_id = ?
        AND (
          (
            ${VALID_CZK}
            AND (
              (
                kind IN ('deposit', 'withdrawal')
                AND (
                  flow_scope = 'external'
                  OR (
                    flow_scope = 'legacy'
                    AND provider IN ('kraken', 'investown', 'mintos')
                  )
                )
              )
              OR kind IN ('dividend', 'interest', 'fee', 'income')
              OR (t.provider='trading212' AND kind='adjustment' AND category='trading212_distribution_payout'
                AND flow_scope='internal')
              OR (
                t.transfer_value_czk IS NULL
                AND provider = 'trading212'
                AND kind = 'transfer'
                AND flow_scope = 'internal'
                AND category IN ('internal_transfer', 'internal_transfer:cfd')
              )
            )
          )
          OR (
            kind = 'transfer'
            AND ${VALID_TRANSFER_CZK}
          )
        )
      ORDER BY occurred_at ASC
    `)
    .all(accountId)
    .map((row) => {
      const provider = String(row.provider || "");
      const kind = String(row.kind);
      const category = String(row.category || "");
      const amount = num(row.amount_czk);
      const explicitTransferValue =
        row.transfer_value_czk === null || row.transfer_value_czk === undefined
          ? null
          : num(row.transfer_value_czk);
      // Only transfers that cross an account boundary may move attributed
      // capital. Trading 212 currency conversions stay inside the same Invest
      // account and therefore must not alter account capital or P/L.
      const transferValue =
        explicitTransferValue !== null
          ? explicitTransferValue
          : provider === "trading212" &&
              kind === "transfer" &&
              String(row.flow_scope || "") === "internal" &&
              (
                category === "internal_transfer" ||
                category === "internal_transfer:cfd"
              )
            ? amount
            : 0;
      return {
        date: transactionAccountingDate(row),
        depositCzk:
          kind === "deposit"
            ? ownerCapitalDelta(provider, kind, amount)
            : 0,
        withdrawalCzk:
          kind === "withdrawal"
            ? -ownerCapitalDelta(provider, kind, amount)
            : 0,
        ownContributionDelta: ownerCapitalDelta(provider, kind, amount),
        rewardDelta:
          kind === "income" &&
          isExternalRewardCategory(category) &&
          (
            String(row.flow_scope || "") === "external" ||
            provider === "investown" ||
            provider === "mintos"
          )
            ? amount
            : 0,
        investmentIncomeCzk:
          kind === "dividend" ||
          kind === "interest" ||
          (kind === "adjustment" && category === "trading212_distribution_payout") ||
          (kind === "income" && !isExternalRewardCategory(category))
            ? amount
            : 0,
        feesCzk:
          kind === "fee"
            ? provider === "investown"
              ? -amount
              : Math.abs(amount)
            : 0,
        transferInCzk:
          kind === "transfer" && transferValue > 0 ? transferValue : 0,
        transferOutCzk:
          kind === "transfer" && transferValue < 0
            ? Math.abs(transferValue)
            : 0,
        transferDelta: kind === "transfer" ? transferValue : 0,
      };
    })
    .sort((left, right) => left.date.localeCompare(right.date));

  const performanceGapRows = db
    .prepare(`
      SELECT provider, occurred_at, raw_json
      FROM transactions t
      WHERE account_id = ?
        AND ${ACCOUNT_FLOW_GAP}
      ORDER BY occurred_at ASC
    `)
    .all(accountId);
  const firstPerformanceGap =
    performanceGapRows
      .map((row) => transactionAccountingDate(row))
      .sort()[0] ?? null;

  const dailyFlowByDate = new Map<
    string,
    {
      depositsCzk: number;
      withdrawalsCzk: number;
      rewardsCzk: number;
      investmentIncomeCzk: number;
      feesCzk: number;
      transferInCzk: number;
      transferOutCzk: number;
    }
  >();
  for (const flow of flowRows) {
    const current = dailyFlowByDate.get(flow.date) ?? {
      depositsCzk: 0,
      withdrawalsCzk: 0,
      rewardsCzk: 0,
      investmentIncomeCzk: 0,
      feesCzk: 0,
      transferInCzk: 0,
      transferOutCzk: 0,
    };
    current.depositsCzk += flow.depositCzk;
    current.withdrawalsCzk += flow.withdrawalCzk;
    current.rewardsCzk += flow.rewardDelta;
    current.investmentIncomeCzk += flow.investmentIncomeCzk;
    current.feesCzk += flow.feesCzk;
    current.transferInCzk += flow.transferInCzk;
    current.transferOutCzk += flow.transferOutCzk;
    dailyFlowByDate.set(flow.date, current);
  }

  let ownContribution = 0;
  let externalRewards = 0;
  let transferAttribution = 0;
  let flowIndex = 0;
  const chartPoints: PortfolioHistoryPoint[] = [];
  const dailyHistory: Array<{
    date: string;
    valueCzk: number | null;
    cashCzk: number;
    investedCzk: number;
    depositsCzk: number;
    withdrawalsCzk: number;
    rewardsCzk: number;
    investmentIncomeCzk: number;
    feesCzk: number;
    transferInCzk: number;
    transferOutCzk: number;
    contributedCzk: number;
    capitalAttributedCzk: number;
    profitCzk: number | null;
    returnPct: number | null;
    source: string;
    quality: string;
    explanation: string;
  }> = [];

  for (const row of snapshotRows) {
    const date = String(row.recorded_at).slice(0, 10);
    while (flowIndex < flowRows.length && flowRows[flowIndex].date <= date) {
      const flow = flowRows[flowIndex];
      ownContribution += flow.ownContributionDelta;
      externalRewards += flow.rewardDelta;
      transferAttribution += flow.transferDelta;
      flowIndex += 1;
    }

    const evidence = snapshotEvidence(row, provider);
    const snapshotQuality = evidence.partial ? "partial" : String(row.quality);
    const snapshotComplete = snapshotQuality !== "partial" && evidence.usable;
    const valuationCovered =
      snapshotComplete &&
      (
        freshness.status === "manual" ||
        freshness.coverageThrough === null ||
        date <= freshness.coverageThrough
      );
    const performanceComplete =
      capitalHistoryComplete && snapshotComplete &&
      (!firstPerformanceGap || date < firstPerformanceGap);
    const capitalAttributed =
      ownContribution + externalRewards + transferAttribution;
    let metric: PortfolioHistoryMetric = {
      ...historyMetric(
        valuationCovered ? num(row.total_value_czk) : null,
        ownContribution,
        externalRewards,
        capitalAttributed,
        performanceComplete,
      ),
      estimatedValueCzk:
        snapshotQuality === "partial" && evidence.usable &&
        (freshness.coverageThrough === null || date <= freshness.coverageThrough)
          ? num(row.total_value_czk) : null,
    };

    // Investown native statements explicitly tell us which cash movements are
    // yield/income/fees. For this provider there is no mark-to-market P/L: loan
    // principal is carried at face value. Use the cumulative investment P/L
    // persisted in each daily snapshot instead of inferring profit only as
    // account value minus owner capital. Contractual penalties, statutory late
    // interest and ordinary yield raise P/L; referral/promo rewards remain
    // visible as external reward capital without inflating investment return.
    if (provider === "investown" && row.raw_json) {
      const snapshotRaw = parseRawObject(row.raw_json);
      const investownHistory =
        snapshotRaw.financeOsInvestownHistory &&
        typeof snapshotRaw.financeOsInvestownHistory === "object"
          ? (snapshotRaw.financeOsInvestownHistory as Record<string, unknown>)
          : null;
      if (
        investownHistory && valuationCovered &&
        performanceComplete
      ) {
        const investmentPnl = Number(investownHistory.investmentPnlCzk);
        const legacyPnl = Number(investownHistory.realizedPnlCzk);
        const explicitProfit = investownHistory.investmentPnlCzk != null && Number.isFinite(investmentPnl)
          ? investmentPnl
          : investownHistory.realizedPnlCzk != null && Number.isFinite(legacyPnl)
            ? legacyPnl
            : null;
        const explicitRewards = Number(investownHistory.externalRewardsCzk);

        if (explicitProfit !== null) {
          metric = {
            ...metric,
            externalRewardsCzk: investownHistory.externalRewardsCzk != null && Number.isFinite(explicitRewards)
              ? explicitRewards
              : metric.externalRewardsCzk,
            profitCzk: explicitProfit,
            returnPct:
              capitalAttributed > 0
                ? (explicitProfit / capitalAttributed) * 100
                : null,
          };
        }
      }
    }

    chartPoints.push({
      date,
      total: metric,
      providers: { [provider]: metric },
      coverage: {
        complete: valuationCovered,
        performanceComplete,
        knownProviders: valuationCovered ? [provider] : [],
        missingProviders: valuationCovered ? [] : [provider],
      },
    });

    const dayFlow = dailyFlowByDate.get(date) ?? {
      depositsCzk: 0,
      withdrawalsCzk: 0,
      rewardsCzk: 0,
      investmentIncomeCzk: 0,
      feesCzk: 0,
      transferInCzk: 0,
      transferOutCzk: 0,
    };
    dailyHistory.push({
      date,
      valueCzk: metric.valueCzk,
      cashCzk: num(row.cash_value_czk),
      investedCzk: num(row.invested_value_czk),
      depositsCzk: dayFlow.depositsCzk,
      withdrawalsCzk: dayFlow.withdrawalsCzk,
      rewardsCzk: dayFlow.rewardsCzk,
      investmentIncomeCzk: dayFlow.investmentIncomeCzk,
      feesCzk: dayFlow.feesCzk,
      transferInCzk: dayFlow.transferInCzk,
      transferOutCzk: dayFlow.transferOutCzk,
      contributedCzk: metric.contributedCzk,
      capitalAttributedCzk: metric.capitalAttributedCzk,
      profitCzk: metric.profitCzk,
      returnPct: metric.returnPct,
      source: String(row.source || "provider"),
      quality: snapshotQuality,
      explanation: evidence.reasons.join(" · ") || (!valuationCovered
        ? "Mimo období výpisu" : !performanceComplete ? "Neúplná historie kapitálu" : ""),
    });
  }

  // Unlike valuations, external cash-flow has a separate ledger timeline.
  // It must not disappear because a daily market-value snapshot is partial.
  const accountCashFlows: PortfolioCashFlowPoint[] = [];
  let accountContributed = 0;
  for (const flow of flowRows) {
    if (flow.ownContributionDelta === 0) continue;
    accountContributed += flow.ownContributionDelta;
    const point: PortfolioCashFlowPoint = {
      date: flow.date,
      totalCzk: accountContributed,
      providers: { [provider]: accountContributed },
      performanceComplete: capitalHistoryComplete &&
        (!firstPerformanceGap || flow.date < firstPerformanceGap),
    };
    if (accountCashFlows.at(-1)?.date === flow.date) {
      accountCashFlows[accountCashFlows.length - 1] = point;
    } else {
      accountCashFlows.push(point);
    }
  }

  const completeChartPoints = chartPoints.filter(
    (point) => point.coverage.complete,
  );
  const chartCoverageStatus: "complete" | "partial" | "insufficient" =
    completeChartPoints.length === chartPoints.length && chartPoints.length > 0
      ? "complete"
      : completeChartPoints.length > 0
        ? "partial"
        : "insufficient";

  const raw = parseRawObject(account.raw_json);
  const rawCoverage =
    raw.coverage && typeof raw.coverage === "object"
      ? (raw.coverage as Record<string, unknown>)
      : {};
  const unknownTypes = Array.isArray(raw.unknownTypes)
    ? raw.unknownTypes.map(String)
    : Array.isArray(rawCoverage.unknownTypes)
      ? rawCoverage.unknownTypes.map(String)
      : [];
  const statementRows =
    raw.statementRows === null || raw.statementRows === undefined
      ? null
      : num(raw.statementRows);

  const trading212ExportInventoryRow =
    provider === "trading212"
      ? db
          .prepare(
            "SELECT value FROM provider_sync_state WHERE provider = 'trading212' AND key = 'full_export_action_inventory' LIMIT 1",
          )
          .get()
      : null;
  const trading212ExportInventory = trading212ExportInventoryRow?.value
    ? parseRawObject(trading212ExportInventoryRow.value)
    : null;

  const trading212SyncState =
    provider === "trading212"
      ? Object.fromEntries(
          db
            .prepare(
              "SELECT key, value FROM provider_sync_state WHERE provider = 'trading212'",
            )
            .all()
            .map((row) => [String(row.key), String(row.value)]),
        )
      : null;
  // Counts are diagnostic only: never silently convert an uncertain
  // deposit into an external contribution merely to fill a graph.
  const trading212CashDiagnostics = provider === "trading212"
    ? db.prepare(`
        SELECT
          SUM(CASE WHEN kind = 'deposit' AND flow_scope = 'external'
            AND amount_czk IS NOT NULL AND
            COALESCE(raw_json, '') NOT LIKE '%"enrichmentOnly":true%'
            THEN ABS(amount_czk) ELSE 0 END) AS confirmedDepositsCzk,
          SUM(CASE WHEN kind = 'withdrawal' AND flow_scope = 'external'
            AND amount_czk IS NOT NULL AND
            COALESCE(raw_json, '') NOT LIKE '%"enrichmentOnly":true%'
            THEN ABS(amount_czk) ELSE 0 END) AS confirmedWithdrawalsCzk,
          SUM(CASE WHEN kind = 'withdrawal' AND flow_scope = 'external'
            AND category LIKE 'card_spend:%'
            AND COALESCE(raw_json, '') NOT LIKE '%"enrichmentOnly":true%'
            THEN ABS(COALESCE(amount_czk, 0)) ELSE 0 END) AS confirmedCardSpendCzk,
          SUM(CASE WHEN kind IN ('deposit', 'withdrawal')
            AND flow_scope = 'external' THEN 1 ELSE 0 END) AS confirmedMovements,
          SUM(CASE WHEN kind = 'deposit' AND flow_scope = 'unclassified'
            THEN 1 ELSE 0 END) AS unresolvedDeposits,
          SUM(CASE WHEN kind = 'deposit' AND flow_scope = 'unclassified'
            THEN ABS(COALESCE(amount_czk, 0)) ELSE 0 END) AS unresolvedDepositsCzk,
          MIN(CASE WHEN kind = 'deposit' AND flow_scope = 'unclassified'
            THEN occurred_at END) AS firstUnresolvedDeposit,
          SUM(CASE WHEN kind IN ('deposit', 'withdrawal')
            AND amount_czk IS NULL AND amount IS NOT NULL
            THEN 1 ELSE 0 END) AS missingFxConversions,
          SUM(CASE WHEN COALESCE(raw_json, '')
            LIKE '%"enrichmentOnly":true%' THEN 1 ELSE 0 END) AS unpairedCsvRows,
          SUM(CASE WHEN COALESCE(raw_json, '')
            LIKE '%"financeOsCsvPrimary":true%' THEN 1 ELSE 0 END) AS csvPrimaryRows
        FROM transactions
        WHERE provider = 'trading212' AND account_id = ?
      `).get(String(account.id))
    : null;


  return {
    id: String(account.id),
    provider,
    externalId: String(account.external_id),
    name: String(account.name),
    type: String(account.type),
    currency: String(account.currency),
    cashValueCzk: num(account.cash_value_czk),
    investedValueCzk: num(account.invested_value_czk),
    totalValueCzk: num(account.total_value_czk),
    realizedPnlCzk: pnlValue(
      account.realized_pnl_czk,
      account.realized_pnl_status,
    ),
    unrealizedPnlCzk: pnlValue(
      account.unrealized_pnl_czk,
      account.unrealized_pnl_status,
    ),
    realizedPnlStatus: String(account.realized_pnl_status || "unknown"),
    unrealizedPnlStatus: String(account.unrealized_pnl_status || "unknown"),
    unclassifiedValueCzk: num(account.unclassified_value_czk),
    reconciliationDifferenceCzk: num(account.reconciliation_difference),
    reconciliationStatus: String(account.reconciliation_status || "unknown"),
    updatedAt: String(account.updated_at),
    dataFreshness: freshness,
    valuationComplete: hasCompleteAccountValuation(provider, account.raw_json),
    performance,
    holdings,
    transactions,
    dailyHistory,
    transactionKinds: kindRows,
    coverage: {
      transactionCount: num(transactionStats?.count),
      firstTransactionAt: transactionStats?.first_at
        ? String(transactionStats.first_at)
        : null,
      lastTransactionAt: transactionStats?.last_at
        ? String(transactionStats.last_at)
        : null,
      snapshotCount: num(snapshotStats?.count),
      providerSnapshotCount: num(snapshotStats?.provider_count),
      reconstructedSnapshotCount: num(snapshotStats?.reconstructed_count),
      partialSnapshotCount: num(snapshotStats?.partial_count),
      firstSnapshotAt: snapshotStats?.first_at
        ? String(snapshotStats.first_at)
        : null,
      lastSnapshotAt: snapshotStats?.last_at
        ? String(snapshotStats.last_at)
        : null,
      holdingCount: holdings.length,
    },
    sourceMetadata: {
      importMode:
        typeof raw.importMode === "string" ? raw.importMode : null,
      balanceMode:
        typeof raw.balanceMode === "string" ? raw.balanceMode : null,
      statementRows,
      lifetimeComplete:
        typeof raw.lifetimeComplete === "boolean"
          ? raw.lifetimeComplete
          : null,
      continuityOk:
        typeof raw.continuityOk === "boolean" ? raw.continuityOk : null,
      costBasisStatus:
        typeof raw.costBasisStatus === "string"
          ? raw.costBasisStatus
          : null,
      unknownTypes,
      historicalReconstruction:
        raw.financeOsHistoricalReconstruction &&
        typeof raw.financeOsHistoricalReconstruction === "object"
          ? (raw.financeOsHistoricalReconstruction as Record<string, unknown>)
          : null,
      apiReadCoverage:
        raw.financeOsApiReadCoverage &&
        typeof raw.financeOsApiReadCoverage === "object"
          ? (raw.financeOsApiReadCoverage as Record<string, unknown>)
          : null,
      fullExportActionInventory: trading212ExportInventory,
      trading212SyncState,
      trading212CashDiagnostics: trading212CashDiagnostics
        ? {
            confirmedMovements: num(trading212CashDiagnostics.confirmedMovements),
            confirmedDepositsCzk: num(trading212CashDiagnostics.confirmedDepositsCzk),
            confirmedWithdrawalsCzk: num(trading212CashDiagnostics.confirmedWithdrawalsCzk),
            confirmedCardSpendCzk: num(trading212CashDiagnostics.confirmedCardSpendCzk),
            unresolvedDeposits: num(trading212CashDiagnostics.unresolvedDeposits),
            unresolvedDepositsCzk: num(trading212CashDiagnostics.unresolvedDepositsCzk),
            firstUnresolvedDeposit: trading212CashDiagnostics.firstUnresolvedDeposit
              ? String(trading212CashDiagnostics.firstUnresolvedDeposit) : null,
            missingFxConversions: num(trading212CashDiagnostics.missingFxConversions),
            unpairedCsvRows: num(trading212CashDiagnostics.unpairedCsvRows),
            csvPrimaryRows: num(trading212CashDiagnostics.csvPrimaryRows),
          } : null,
    },
    chart: {
      providers: [provider],
      points: chartPoints,
      cashFlows: accountCashFlows,
      coverage: {
        completePointCount: completeChartPoints.length,
        totalPointCount: chartPoints.length,
        firstCompleteDate: completeChartPoints[0]?.date ?? null,
        latestCompleteDate: completeChartPoints.at(-1)?.date ?? null,
        status: chartCoverageStatus,
      },
    },
  };
}


export function getAssetDetail(symbolInput: string, preferredAssetId?: string) {
  const db = getDb();
  const scope = selectInvestmentAsset(db, symbolInput, preferredAssetId);
  if (!scope) return null;
  const asset = scope.selected;
  const symbol = String(asset.symbol);
  const assets = [asset];

  const holdings = db
    .prepare(`
      SELECT
        h.id,
        h.asset_id,
        h.quantity,
        h.average_price,
        h.current_price,
        h.currency,
        h.market_value,
        h.market_value_czk,
        h.unrealized_pnl,
        h.unrealized_pnl_czk,
        a.provider,
        a.name AS account_name
      FROM holdings h
      JOIN accounts a ON a.id = h.account_id
      WHERE h.asset_id = ?
      ORDER BY h.market_value_czk DESC
    `)
    .all(asset.id)
    .map((row) => ({
      id: String(row.id),
      assetId: String(row.asset_id),
      provider: String(row.provider),
      accountName: String(row.account_name),
      quantity: num(row.quantity),
      averagePrice:
        row.average_price === null ? null : num(row.average_price),
      currentPrice:
        row.current_price === null ? null : num(row.current_price),
      currency: String(row.currency),
      marketValue: num(row.market_value),
      marketValueCzk: num(row.market_value_czk),
      unrealizedPnl:
        row.unrealized_pnl === null ? null : num(row.unrealized_pnl),
      unrealizedPnlCzk:
        row.unrealized_pnl_czk === null
          ? null
          : num(row.unrealized_pnl_czk),
    }));

  const transactions = db
    .prepare(`
      SELECT
        t.id,
        t.provider,
        t.kind,
        t.occurred_at,
        t.currency,
        t.amount,
        t.amount_czk,
        t.quantity,
        t.price,
        t.fee,
        t.note,
        t.category,
        a.name AS account_name
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE t.asset_id = ?
      ORDER BY t.occurred_at DESC
    `)
    .all(asset.id)
    .map((row) => ({
      id: String(row.id),
      provider: String(row.provider),
      kind: String(row.kind),
      occurredAt: String(row.occurred_at),
      currency: String(row.currency),
      amount: num(row.amount),
      amountCzk: typeof row.amount_czk === 'number' && Number.isFinite(row.amount_czk) ? row.amount_czk : null,
      category: row.category === null ? null : String(row.category),
      quantity: row.quantity === null ? null : num(row.quantity),
      price: row.price === null ? null : num(row.price),
      fee: row.fee === null ? null : num(row.fee),
      note: row.note ? String(row.note) : null,
      accountName: String(row.account_name),
    }));

  const totals=summarizeLedgerReportRows(transactions.map(tx=>({provider:tx.provider,kind:tx.kind,category:tx.category,amount_czk:tx.amountCzk})));
  const summary={
    ...totals,
    buysCzk:totals.purchasesCzk,
    sellsCzk:totals.salesCzk,
    principalInCzk:totals.principalInvestedCzk,
    principalOutCzk:totals.principalReturnedCzk,
  };

  let metadata: {
    loanName: string | null;
    projectUrl: string | null;
    projectType: string | null;
    investedPrincipal: number | null;
    returnedPrincipal: number | null;
    receivedInterestCzk: number | null;
    reservedOfferCzk: number | null;
    isin: string | null;
    loanCount: number | null;
    totalInvested: number | null;
    totalReturned: number | null;
    receivedInterest: number | null;
    currentPrincipal: number | null;
    bond: boolean | null;
  } | null = null;

  const firstRaw = assets[0].raw_json ? String(assets[0].raw_json) : "";
  if (firstRaw) {
    try {
      const parsed = JSON.parse(firstRaw) as Record<string, unknown>;
      metadata = {
        loanName:
          typeof parsed.loanName === "string" && parsed.loanName
            ? parsed.loanName
            : null,
        projectUrl:
          typeof parsed.projectUrl === "string" && parsed.projectUrl
            ? parsed.projectUrl
            : null,
        projectType:
          typeof parsed.projectType === "string" && parsed.projectType
            ? parsed.projectType
            : null,
        investedPrincipal:
          parsed.investedPrincipal === null ||
          parsed.investedPrincipal === undefined
            ? null
            : num(parsed.investedPrincipal),
        returnedPrincipal:
          parsed.returnedPrincipal === null ||
          parsed.returnedPrincipal === undefined
            ? null
            : num(parsed.returnedPrincipal),
        receivedInterestCzk:
          parsed.receivedInterestCzk === null ||
          parsed.receivedInterestCzk === undefined
            ? null
            : num(parsed.receivedInterestCzk),
        reservedOfferCzk:
          parsed.reservedOfferCzk === null ||
          parsed.reservedOfferCzk === undefined
            ? null
            : num(parsed.reservedOfferCzk),
        isin:
          typeof parsed.isin === "string" && parsed.isin
            ? parsed.isin
            : null,
        loanCount:
          parsed.loanCount === null || parsed.loanCount === undefined
            ? null
            : num(parsed.loanCount),
        totalInvested:
          parsed.totalInvested === null || parsed.totalInvested === undefined
            ? null
            : num(parsed.totalInvested),
        totalReturned:
          parsed.totalReturned === null || parsed.totalReturned === undefined
            ? null
            : num(parsed.totalReturned),
        receivedInterest:
          parsed.receivedInterest === null || parsed.receivedInterest === undefined
            ? null
            : num(parsed.receivedInterest),
        currentPrincipal:
          parsed.currentPrincipal === null || parsed.currentPrincipal === undefined
            ? null
            : num(parsed.currentPrincipal),
        bond:
          typeof parsed.bond === "boolean" ? parsed.bond : null,
      };
    } catch {
      metadata = null;
    }
  }

  const currentValueCzk = holdings.reduce(
    (sum, holding) => sum + holding.marketValueCzk,
    0,
  );
  const unrealizedPnlCzk = completeInvestmentPnl(holdings);

  return {
    assetId: String(asset.id),
    symbol,
    alternatives: scope.candidates.map((row: Record<string, unknown>) => ({
      id: String(row.id), symbol: String(row.symbol), name: String(row.name),
      provider: String(row.provider), currency: String(row.currency),
      isin: row.isin ? String(row.isin) : null,
      listingSymbol: row.listing_symbol ? String(row.listing_symbol) : null,
      heldValueCzk: num(row.held_value),
    })),
    name: String(assets[0].name),
    assetClass: String(assets[0].asset_class),
    providers: assets.map((asset) => String(asset.provider)),
    currencies: Array.from(new Set(assets.map((asset) => String(asset.currency)))),
    currentValueCzk,
    unrealizedPnlCzk,
    holdings,
    transactions,
    metadata,
    summary: {
      ...summary,
      netTradeCashFlowCzk: summary.sellsCzk - summary.buysCzk,
    },
  };
}


function buildHistoryData(db:ReturnType<typeof getDb>) {

  const interactiveChart = getPortfolioHistoryChartData(db);
  const snapshotRows = getCombinedSnapshotSeries(interactiveChart);

  const investOnly = num(db.prepare(
    "SELECT COUNT(*) AS n FROM accounts WHERE provider='trading212' AND type IN ('brokerage','crypto','p2p')",
  ).get()?.n) === 1;
  const flowRows = readPortfolioCapitalRows(db, investOnly);

  const flowByDay = new Map<
    string,
    {
      depositsCzk: number;
      withdrawalsCzk: number;
      cardSpendCzk: number;
      cardRefundsCzk: number;
      externalRewardsCzk: number;
      portfolioTransfersCzk: number;
    }
  >();

  for (const row of flowRows) {
    const day = transactionAccountingDate(row);
    const current = flowByDay.get(day) ?? {
      depositsCzk: 0,
      withdrawalsCzk: 0,
      cardSpendCzk: 0,
      cardRefundsCzk: 0,
      externalRewardsCzk: 0,
      portfolioTransfersCzk: 0,
    };
    const provider = String(row.provider);
    const kind = String(row.kind);
    const category = String(row.category || "");
    const amount = num(row.amount_czk);
    const capitalDelta = ownerCapitalDelta(provider, kind, amount);
    if (kind === "transfer") {
      current.portfolioTransfersCzk += num(row.transfer_value_czk ?? row.amount_czk);
    } else if (kind === "deposit" && category.startsWith("card_refund:")) {
      current.cardRefundsCzk += Math.abs(amount);
    } else if (kind === "deposit") {
      current.depositsCzk += capitalDelta;
    } else if (kind === "withdrawal" && category.startsWith("card_spend:")) {
      current.cardSpendCzk += Math.abs(amount);
    } else if (kind === "withdrawal") {
      current.withdrawalsCzk += -capitalDelta;
    } else if (kind === "income" && isExternalRewardCategory(category)) {
      current.externalRewardsCzk += amount;
    }
    flowByDay.set(day, current);
  }

  let cumulative = 0;
  let cumulativeExternalRewards = 0;
  let cumulativeTransfers = 0;
  const contributionSeries = [...flowByDay.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([date, flow]) => {
    const netOwnerFlow =
      flow.depositsCzk -
      flow.withdrawalsCzk -
      flow.cardSpendCzk +
      flow.cardRefundsCzk;
    cumulative += netOwnerFlow;
    cumulativeExternalRewards += flow.externalRewardsCzk;
    cumulativeTransfers += flow.portfolioTransfersCzk;
    return {
      date,
      depositsCzk: flow.depositsCzk,
      withdrawalsCzk: flow.withdrawalsCzk,
      cardSpendCzk: flow.cardSpendCzk,
      cardRefundsCzk: flow.cardRefundsCzk,
      externalRewardsCzk: flow.externalRewardsCzk,
      netFlowCzk: netOwnerFlow,
      portfolioTransfersCzk: flow.portfolioTransfersCzk,
      capitalForPnlCzk: netOwnerFlow + flow.externalRewardsCzk + flow.portfolioTransfersCzk,
      cumulativeNetContributedCzk: cumulative,
      cumulativeExternalRewardsCzk: cumulativeExternalRewards,
      cumulativeCapitalForPnlCzk: cumulative + cumulativeExternalRewards + cumulativeTransfers,
    };
  });

  const capitalFlowMonths = new Map<
    string,
    {
      month: string;
      depositsCzk: number;
      withdrawalsCzk: number;
      cardSpendCzk: number;
      cardRefundsCzk: number;
      externalRewardsCzk: number;
      portfolioTransfersCzk: number;
    }
  >();

  for (const item of contributionSeries) {
    const month = item.date.slice(0, 7);
    const current = capitalFlowMonths.get(month) ?? {
      month,
      depositsCzk: 0,
      withdrawalsCzk: 0,
      cardSpendCzk: 0,
      cardRefundsCzk: 0,
      externalRewardsCzk: 0,
      portfolioTransfersCzk: 0,
    };
    current.depositsCzk += item.depositsCzk;
    current.withdrawalsCzk += item.withdrawalsCzk;
    current.cardSpendCzk += item.cardSpendCzk;
    current.cardRefundsCzk += item.cardRefundsCzk;
    current.externalRewardsCzk += item.externalRewardsCzk;
    current.portfolioTransfersCzk += item.portfolioTransfersCzk;
    capitalFlowMonths.set(month, current);
  }

  const monthlyCapitalFlows = [...capitalFlowMonths.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((item) => ({
      ...item,
      netContributedCzk:
        item.depositsCzk -
        item.withdrawalsCzk -
        item.cardSpendCzk +
        item.cardRefundsCzk,
      netCardSpendCzk: item.cardSpendCzk - item.cardRefundsCzk,
      capitalForPnlCzk:
        item.depositsCzk -
        item.withdrawalsCzk -
        item.cardSpendCzk +
        item.cardRefundsCzk +
        item.externalRewardsCzk + item.portfolioTransfersCzk,
    }));

  const coverage = db
    .prepare(`
      SELECT
        a.id,
        a.provider,
        a.name,
        a.type,
        COALESCE(t.transaction_count, 0) AS transaction_count,
        t.oldest_transaction,
        t.newest_transaction,
        COALESCE(s.snapshot_count, 0) AS snapshot_count,
        s.first_snapshot,
        s.last_snapshot
      FROM accounts a
      LEFT JOIN (
        SELECT
          account_id,
          COUNT(*) AS transaction_count,
          MIN(occurred_at) AS oldest_transaction,
          MAX(occurred_at) AS newest_transaction
        FROM transactions
        GROUP BY account_id
      ) t ON t.account_id = a.id
      LEFT JOIN (
        SELECT
          account_id,
          COUNT(*) AS snapshot_count,
          MIN(recorded_at) AS first_snapshot,
          MAX(recorded_at) AS last_snapshot
        FROM snapshots
        GROUP BY account_id
      ) s ON s.account_id = a.id
      ORDER BY a.name ASC
    `)
    .all()
    .map((row) => ({
      id: String(row.id),
      provider: String(row.provider),
      name: String(row.name),
      type: String(row.type),
      transactionCount: num(row.transaction_count),
      oldestTransaction: row.oldest_transaction
        ? String(row.oldest_transaction)
        : null,
      newestTransaction: row.newest_transaction
        ? String(row.newest_transaction)
        : null,
      snapshotCount: num(row.snapshot_count),
      firstSnapshot: row.first_snapshot ? String(row.first_snapshot) : null,
      lastSnapshot: row.last_snapshot ? String(row.last_snapshot) : null,
    }));

  const oldestKnownTransaction = coverage
    .map((item) => item.oldestTransaction)
    .filter((value): value is string => Boolean(value))
    .sort()[0] ?? null;

  const firstSnapshot = snapshotRows[0]?.date ?? null;
  const latestSnapshot = snapshotRows.at(-1)?.date ?? null;

  const depositsCzk = contributionSeries.reduce(
    (sum, item) => sum + item.depositsCzk,
    0,
  );
  const withdrawalsCzk = contributionSeries.reduce(
    (sum, item) => sum + item.withdrawalsCzk,
    0,
  );
  const cardSpendCzk = contributionSeries.reduce(
    (sum, item) => sum + item.cardSpendCzk,
    0,
  );
  const cardRefundsCzk = contributionSeries.reduce(
    (sum, item) => sum + item.cardRefundsCzk,
    0,
  );
  const externalRewardsCzk = contributionSeries.reduce(
    (sum, item) => sum + item.externalRewardsCzk,
    0,
  );

  const unresolvedHistory = db
    .prepare(`
      SELECT
        SUM(
          CASE
            WHEN t.kind IN ('deposit', 'withdrawal') OR ${MISSING_EXTERNAL_CZK} THEN 1
            ELSE 0
          END
        ) AS cash_count,
        SUM(
          CASE
            WHEN t.kind IN ('deposit', 'withdrawal')
              AND ${VALID_CZK}
            THEN ABS(t.amount_czk)
            ELSE 0
          END
        ) AS cash_value_czk,
        SUM(CASE WHEN t.kind = 'transfer' THEN 1 ELSE 0 END) AS transfer_count,
        SUM(CASE WHEN t.kind = 'adjustment' THEN 1 ELSE 0 END) AS adjustment_count,
        SUM(
          CASE
            WHEN t.kind = 'adjustment'
              AND ${VALID_CZK}
            THEN ABS(t.amount_czk)
            ELSE 0
          END
        ) AS adjustment_value_czk
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE a.type IN ('brokerage', 'crypto', 'p2p')
        AND (${PORTFOLIO_FLOW_GAP} OR (${investOnly ? 1 : 0} = 1 AND t.provider='trading212'
          AND t.kind='transfer' AND t.flow_scope='internal' AND t.category='internal_transfer:cfd'
          AND ${ACCOUNT_FLOW_GAP}))
    `)
    .get();

  return {
    snapshots: snapshotRows,
    contributions: contributionSeries,
    monthlyCapitalFlows,
    chart: interactiveChart,
    coverage,
    summary: {
      oldestKnownTransaction,
      firstSnapshot,
      latestSnapshot,
      depositsCzk,
      withdrawalsCzk,
      cardSpendCzk,
      cardRefundsCzk,
      netCardSpendCzk: cardSpendCzk - cardRefundsCzk,
      externalRewardsCzk,
      netContributedCzk:
        depositsCzk -
        withdrawalsCzk -
        cardSpendCzk +
        cardRefundsCzk,
      capitalForPnlCzk:
        depositsCzk -
        withdrawalsCzk -
        cardSpendCzk +
        cardRefundsCzk +
        externalRewardsCzk + cumulativeTransfers,
      unresolvedCashFlowCount: num(unresolvedHistory?.cash_count),
      unresolvedCashFlowCzk: num(unresolvedHistory?.cash_value_czk),
      unresolvedWalletTransferCount: num(unresolvedHistory?.transfer_count),
      unresolvedAdjustmentCount: num(unresolvedHistory?.adjustment_count),
      unresolvedAdjustmentCzk: num(unresolvedHistory?.adjustment_value_czk),
    },
  };
}

// The full report includes its own chart snapshot. Keep the lightweight chart
// cache independent so other routes never need to compute the full report.
const cachedHistoryReport=createRevisionReadCache(buildHistoryData);
export function getHistoryData(){
 return cachedHistoryReport(getDb(),new Date().toISOString().slice(0,10));
}
