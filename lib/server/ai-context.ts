import { defaultAiContextOptions, projectAiTransaction, type AiContextOptions } from "@/lib/shared/ai-context-options";
import { getPlanData } from "@/lib/server/plan";
import { listJournalEntries } from "@/lib/server/journal";
import {
  getCashFlowData,
  getDashboardData,
  getInsightsData,
  getPerformanceData,
  getTransactions,
} from "@/lib/server/analytics";
import { reconstructPricedHoldingsHistory } from "@/lib/server/historical-prices";
import { getInvestownImportStatus } from "@/lib/server/investown";
import { getTrading212CardStatus } from "@/lib/server/trading212-card";
import { getPhantomStatus } from "@/lib/server/integrations/phantom";

export function buildAiContext(options: Readonly<AiContextOptions> = defaultAiContextOptions) {
  const dashboard = getDashboardData({ includeRecentTransactions: false });
  const performance = getPerformanceData();
  const cashFlow = getCashFlowData(24, { includeLabels: options.cashFlowLabels });
  // Share the exact request-local financial results; insights only reads the last three cash-flow months.
  const insights = getInsightsData({ dashboard, cashFlow, performance });
  const plan = getPlanData();
  const journal = options.journal ? listJournalEntries(100).map(({symbol, title, thesis, createdAt, reviewAt, status}) => ({symbol, title, thesis, createdAt, reviewAt, status})) : [];
  const transactions = options.transactions ? getTransactions(250).map(projectAiTransaction) : [];
  const reconstructedHistory = reconstructPricedHoldingsHistory();
  const providerCoverage = options.providerDetails ? {
    investown: getInvestownImportStatus(),
    trading212Card: getTrading212CardStatus(),
    phantom: getPhantomStatus(),
  } : null;

  return {
    schema: "financeos-ai-context-v2",
    generatedAt: new Date().toISOString(),
    reportingCurrency: "CZK",
    portfolio: {
      summary: dashboard.summary,
      accounts: dashboard.accounts,
      holdings: dashboard.holdings,
      allocation: dashboard.allocation,
      snapshots: dashboard.portfolioSeries,
    },
    performance,
    cashFlow,
    plan,
    investmentJournal: journal,
    insights: {
      largestHolding: insights.largestHolding,
      topThreeSharePct: insights.topThreeSharePct,
      providerRanking: insights.providerRanking,
      assetClassRanking: insights.assetClassRanking,
      recentSavingsRate: insights.recentSavingsRate,
      dataWarnings: insights.warnings,
    },
    recentTransactions: transactions,
    providerCoverage,
    historicalMarketData: {
      priceCoverage: reconstructedHistory.assetCoverage,
      reconstructedPricedPositions: reconstructedHistory.series.slice(-365),
      note:
        "Reconstructed priced positions exclude historical cash and assets without imported price coverage.",
    },
    privacy: {
      apiSecretsIncluded: false,
      encryptedCredentialsIncluded: false,
      providerRawJsonIncluded: false,
      selectedSections: {...options},
      containsPersonalFinancialData: true,
      journalMayContainSensitiveFreeText: options.journal,
      providerDetailsMayContainPersonalData: options.providerDetails,
      cashFlowLabelsMayContainSensitiveFreeText: options.cashFlowLabels,
    },
    limitations: [
      "Optional sections are omitted unless explicitly selected; empty arrays or null do not imply absence of records.",
      "Transaction analytics omit notes, external IDs, account labels, categories and source labels.",
      "Cash-flow totals and monthly aggregates are always included; category and source breakdowns (which span all recorded history) require their own opt-in.",
      "Review the downloaded file before sharing it; portfolio values and names remain personal financial data.",
      "Historical mark-to-market values before the first FinanceOS snapshot may be incomplete.",
      "Performance metrics depend on provider/import coverage of deposits and withdrawals.",
      "Kraken asset-level cost basis can be incomplete when assets were transferred into the account.",
      "Phantom is watch-only and current valuation can be partial for unsupported Solana token mints.",
      "Investown history is reconstructed from the imported statement and is only as complete as that export.",
    ],
  };
}
