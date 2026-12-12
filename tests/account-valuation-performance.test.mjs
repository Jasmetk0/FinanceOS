import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { readAccountPerformanceFlows } from "../lib/server/account-performance-flows.ts";
import { hasCompleteAccountValuation } from "../lib/shared/account-valuation.ts";
import { hasCompleteMintosHistory } from "../lib/shared/mintos-statement-coverage.ts";
import { trading212HistoryTraversalComplete, trading212ExportBackfillComplete } from "../lib/shared/trading212-history-coverage.mjs";
import { buildDailyContributionLedger, indexHistoryAccounts, historyProviderCoverage } from "../lib/shared/history-timeline.ts";
import { solveXirr } from "../lib/shared/xirr.ts";
import { ACCOUNT_FLOW_GAP, PORTFOLIO_FLOW_GAP, VALID_CZK, VALID_TRANSFER_CZK, MISSING_EXTERNAL_CZK } from "../lib/server/performance-flow-gaps.ts";
import { isPerformanceExternalRewardCategory } from "../lib/investown-semantics.mjs";

// Exercise the actual production calculations against SQLite without importing
// the application singleton. AST selection handles both LF and Windows CRLF,
// multiline imports and type declarations without initializing a user's data.
const source = readFileSync(new URL("../lib/server/analytics.ts", import.meta.url), "utf8");
function compileCalculation(text) {
  const wanted = new Set([
    "num", "pnlIsKnown", "pnlValue", "parseRawObject", "isoDate", "nextIsoDate",
    "isExternalRewardCategory", "ownerCapitalDelta", "transactionAccountingDate",
    "accountDataFreshness", "readTrading212CapitalHistoryState", "hasCompleteAccountCapitalHistory", "historyMetric",
    "readPortfolioCapitalRows", "getCombinedSnapshotSeries", "buildHistoryData", "laterActivitySql", "snapshotEvidence", "getPortfolioHistoryChartData", "calculateAccountPerformanceRows", "getPerformanceData", "getAccountDetail",
  ]);
  const ast = ts.createSourceFile("analytics.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const functions = ast.statements.filter(node => ts.isFunctionDeclaration(node) && wanted.has(node.name?.text));
  assert.equal(functions.length, wanted.size, "Every selected production function must be present");
  const calculation = functions.map(node => node.getText(ast).replace(/^export\s+/, "")).join("\n");
  const { outputText } = ts.transpileModule(calculation, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return new Function(
    "getDb", "readAccountPerformanceFlows", "hasCompleteAccountValuation", "hasCompleteMintosHistory",
    "trading212HistoryTraversalComplete", "trading212ExportBackfillComplete",
    "solveXirr", "ACCOUNT_FLOW_GAP", "PORTFOLIO_FLOW_GAP", "VALID_CZK", "VALID_TRANSFER_CZK", "isPerformanceExternalRewardCategory", "MISSING_EXTERNAL_CZK",
    "buildDailyContributionLedger", "indexHistoryAccounts", "historyProviderCoverage",
    outputText + "\nreturn { getPerformanceData, getPortfolioHistoryChartData, getAccountDetail, buildHistoryData };",
  );
}
const loadCalculation = compileCalculation(source);

function fixture(t, loader = loadCalculation) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, provider TEXT, name TEXT, type TEXT, total_value_czk REAL,
      realized_pnl_czk REAL, unrealized_pnl_czk REAL,
      realized_pnl_status TEXT, unrealized_pnl_status TEXT, updated_at TEXT, raw_json TEXT,
      external_id TEXT DEFAULT 'wallet', currency TEXT DEFAULT 'CZK',
      cash_value_czk REAL DEFAULT 0, invested_value_czk REAL DEFAULT 5000,
      unclassified_value_czk REAL DEFAULT 0, reconciliation_difference REAL DEFAULT 0,
      reconciliation_status TEXT DEFAULT 'unknown'
    );
    CREATE TABLE transactions (
      account_id TEXT, provider TEXT, kind TEXT, category TEXT, occurred_at TEXT,
      amount_czk REAL, transfer_value_czk REAL, flow_scope TEXT, raw_json TEXT,
      id TEXT PRIMARY KEY DEFAULT 'deposit', external_id TEXT DEFAULT 'deposit',
      currency TEXT DEFAULT 'CZK', amount REAL DEFAULT 10000, asset_id TEXT,
      quantity REAL, price REAL, fee REAL, note TEXT, source_label TEXT
    );
    CREATE TABLE snapshots (
      account_id TEXT, recorded_at TEXT, total_value_czk REAL, quality TEXT,
      cash_value_czk REAL DEFAULT 0, invested_value_czk REAL DEFAULT 5000,
      source TEXT DEFAULT 'provider', raw_json TEXT DEFAULT '{}'
    );
    CREATE TABLE assets (id TEXT PRIMARY KEY, symbol TEXT, name TEXT, asset_class TEXT);
    CREATE TABLE holdings (
      id TEXT PRIMARY KEY, account_id TEXT, asset_id TEXT, quantity REAL,
      average_price REAL, current_price REAL, currency TEXT, market_value REAL,
      market_value_czk REAL, unrealized_pnl REAL, unrealized_pnl_czk REAL, raw_json TEXT
    );
    CREATE TABLE provider_sync_state (provider TEXT, key TEXT, value TEXT);
  `);
  const now = new Date().toISOString();
  db.prepare("INSERT INTO accounts (id,provider,name,type,total_value_czk,realized_pnl_czk,unrealized_pnl_czk,realized_pnl_status,unrealized_pnl_status,updated_at,raw_json) VALUES ('wallet','phantom','Synthetic wallet','crypto',5000,0,0,'unknown','unknown',?,?)")
    .run(now, JSON.stringify({ valuationStatus: "partial", unpricedMints: ["unpriced"] }));
  const earlier = new Date(Date.now() - 365.2425 * 86400_000).toISOString();
  db.prepare("INSERT INTO transactions (account_id,provider,kind,category,occurred_at,amount_czk,transfer_value_czk,flow_scope,raw_json) VALUES ('wallet','phantom','deposit',NULL,?,10000,NULL,'external','{}')").run(earlier);
  db.prepare("INSERT INTO snapshots (account_id,recorded_at,total_value_czk,quality) VALUES ('wallet',?,5000,'verified')").run(now);
  const calculations = loader(
    () => db, readAccountPerformanceFlows, hasCompleteAccountValuation, hasCompleteMintosHistory,
    trading212HistoryTraversalComplete, trading212ExportBackfillComplete,
    solveXirr, ACCOUNT_FLOW_GAP, PORTFOLIO_FLOW_GAP, VALID_CZK, VALID_TRANSFER_CZK, isPerformanceExternalRewardCategory, MISSING_EXTERNAL_CZK,
    buildDailyContributionLedger, indexHistoryAccounts, historyProviderCoverage,
  );
  return {
    db, getPerformanceData: calculations.getPerformanceData,
    getHistory: () => calculations.getPortfolioHistoryChartData(db),
    report: () => calculations.buildHistoryData(db),
    getDetail: () => calculations.getAccountDetail("wallet"),
  };
}

function assertUnknownPerformance(data) {
  for (const row of [data.accounts[0], data.totals]) {
    assert.equal(row.currentValueCzk, 5000);
    assert.equal(row.netContributedCzk, 10000);
    assert.equal(row.performanceStatus, "partial");
    assert.equal(row.estimatedProfitCzk, null);
    assert.equal(row.simpleReturnPct, null);
    assert.equal(row.xirrPct, null);
  }
}

test("today's partial Phantom valuation cannot manufacture account or portfolio losses", t => {
  const { db, getPerformanceData } = fixture(t);
  for (const raw of [
    { valuationStatus: "partial", unpricedMints: ["unpriced"] },
    { valuationStatus: "pending", unpricedMints: [] },
    { valuationStatus: "complete", unpricedMints: ["unpriced"] },
    {}, null, "{broken",
  ]) {
    db.prepare("UPDATE accounts SET raw_json=?").run(typeof raw === "string" ? raw : JSON.stringify(raw));
    const data = getPerformanceData();
    assert.equal(data.accounts[0].valueIsCurrent, true);
    assert.equal(data.accounts[0].valuationComplete, false);
    assert.equal(data.accounts[0].capitalHistoryComplete, true);
    assert.equal(data.totals.incompleteValuationCount, 1);
    assert.equal(data.totals.incompleteHistoryCount, 0);
    assert.equal(data.totals.staleValuationCount, 0);
    assertUnknownPerformance(data);
  }
});

test("complete valuation restores calculated performance; other providers retain their semantics", t => {
  const { db, getPerformanceData } = fixture(t);
  for (const [provider, raw] of [
    ["phantom", { valuationStatus: "complete", unpricedMints: [] }],
    ["kraken", {}],
  ]) {
    db.prepare("UPDATE accounts SET provider=?,raw_json=?").run(provider, JSON.stringify(raw));
    const data = getPerformanceData();
    assert.equal(data.totals.incompleteValuationCount, 0);
    assert.equal(data.totals.incompleteHistoryCount, 0);
    for (const row of [data.accounts[0], data.totals]) {
      assert.equal(row.performanceStatus, "complete");
      assert.equal(row.estimatedProfitCzk, -5000);
      assert.equal(row.simpleReturnPct, -50);
      assert.ok(Math.abs(row.xirrPct + 50) < 0.0001);
    }
  }
});

test("complete pricing still cannot override a missing capital flow", t => {
  const { db, getPerformanceData } = fixture(t);
  db.prepare("UPDATE accounts SET raw_json=?").run(JSON.stringify({ valuationStatus: "complete", unpricedMints: [] }));
  db.exec("UPDATE transactions SET amount_czk=NULL");
  const data = getPerformanceData();
  assert.equal(data.accounts[0].valuationComplete, true);
  assert.equal(data.totals.incompleteValuationCount, 0);
  assert.equal(data.totals.unclassifiedFlowCount, 1);
  assert.equal(data.accounts[0].unclassifiedFlowCount, 1);
  assert.equal(data.accounts[0].estimatedProfitCzk, null);
  assert.equal(data.totals.estimatedProfitCzk, null);
});

const manualMintos = {
  valuationStatus: "complete", currentValueSource: "manual-total",
  historyCoverageVersion: 1, historyCoverage: "partial", lifetimeComplete: false,
};
const completeMintos = {
  valuationStatus: "complete", currentValueSource: "complete-statement",
  historyCoverageVersion: 1, historyCoverage: "complete-from-inception", lifetimeComplete: true,
};
function mintosAccount(db, raw) {
  db.prepare("UPDATE accounts SET provider='mintos',type='p2p',raw_json=?").run(JSON.stringify(raw));
  db.exec("UPDATE transactions SET provider='mintos'");
}

test("a known Mintos current total does not prove complete owner capital history", t => {
  const { db, getPerformanceData } = fixture(t);
  mintosAccount(db, manualMintos);
  const data = getPerformanceData();
  assert.equal(data.accounts[0].valuationComplete, true);
  assert.equal(data.accounts[0].capitalHistoryComplete, false);
  assert.equal(data.accounts[0].unclassifiedFlowCount, 0);
  assert.equal(data.totals.incompleteValuationCount, 0);
  assert.equal(data.totals.incompleteHistoryCount, 1);
  assert.equal(data.totals.unclassifiedFlowCount, 0);
  assertUnknownPerformance(data);
});

test("only the validated Mintos history contract enables full-period performance", t => {
  const { db, getPerformanceData } = fixture(t);
  for (const overrides of [
    { historyCoverageVersion: undefined },
    { historyCoverageVersion: "1" },
    { historyCoverage: "partial" },
    { lifetimeComplete: false },
    { historyCoverageVersion: undefined, historyCoverage: undefined, lifetimeComplete: true },
  ]) {
    const raw = { ...completeMintos, currentValueSource: "manual-total", ...overrides };
    mintosAccount(db, raw);
    const data = getPerformanceData();
    assert.equal(data.accounts[0].valuationComplete, raw.historyCoverageVersion === 1);
    assert.equal(data.accounts[0].capitalHistoryComplete, false);
    assert.equal(data.totals.incompleteHistoryCount, 1);
    assertUnknownPerformance(data);
  }
  mintosAccount(db, completeMintos);
  let data = getPerformanceData();
  assert.equal(data.accounts[0].capitalHistoryComplete, true);
  assert.equal(data.totals.incompleteHistoryCount, 0);
  for (const row of [data.accounts[0], data.totals]) {
    assert.equal(row.performanceStatus, "complete");
    assert.equal(row.estimatedProfitCzk, -5000);
    assert.equal(row.simpleReturnPct, -50);
    assert.ok(Math.abs(row.xirrPct + 50) < 0.0001);
  }
  db.exec("UPDATE transactions SET amount_czk=NULL");
  data = getPerformanceData();
  assert.equal(data.accounts[0].capitalHistoryComplete, true);
  assert.equal(data.totals.unclassifiedFlowCount, 1);
  assert.equal(data.accounts[0].estimatedProfitCzk, null);
  assert.equal(data.totals.estimatedProfitCzk, null);
});

test("Mintos historical valuation remains known while unsupported historical profit is withheld", t => {
  const { db, getHistory } = fixture(t);
  mintosAccount(db, manualMintos);
  let history = getHistory();
  assert.equal(history.points.length, 1);
  assert.equal(history.points[0].coverage.complete, true);
  assert.equal(history.points[0].coverage.performanceComplete, false);
  for (const row of [history.points[0].total, history.points[0].providers.mintos]) {
    assert.equal(row.valueCzk, 5000);
    assert.equal(row.contributedCzk, 10000);
    assert.equal(row.profitCzk, null);
    assert.equal(row.returnPct, null);
  }
  assert.equal(history.cashFlows[0].totalCzk, 10000);
  assert.equal(history.cashFlows[0].performanceComplete, false);
  mintosAccount(db, completeMintos);
  history = getHistory();
  assert.equal(history.points[0].coverage.performanceComplete, true);
  assert.equal(history.cashFlows[0].performanceComplete, true);
  for (const row of [history.points[0].total, history.points[0].providers.mintos]) {
    assert.equal(row.valueCzk, 5000);
    assert.equal(row.profitCzk, -5000);
    assert.equal(row.returnPct, -50);
  }
});

test("the production calculation harness works with Windows CRLF source", t => {
  const loader = compileCalculation(source.replace(/\r?\n/g, "\r\n"));
  const { getPerformanceData } = fixture(t, loader);
  assertUnknownPerformance(getPerformanceData());
});

test("account detail preserves verified Mintos values and known capital while withholding unsupported history returns", t => {
  const { db, getDetail } = fixture(t);
  mintosAccount(db, manualMintos);
  const stored = () => Object.fromEntries(["accounts", "transactions", "snapshots"].map(table =>
    [table, db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all().map(row => ({ ...row }))]));
  const before = stored();
  let detail = getDetail();
  assert.equal(detail.valuationComplete, true);
  assert.equal(detail.performance.capitalHistoryComplete, false);
  assert.equal(detail.performance.estimatedProfitCzk, null);
  assert.equal(detail.chart.coverage.status, "complete"); // Price coverage remains known.
  assert.equal(detail.chart.points.length, 1);
  assert.equal(detail.chart.points[0].coverage.complete, true);
  assert.equal(detail.chart.points[0].coverage.performanceComplete, false);
  for (const row of [detail.chart.points[0].total, detail.chart.points[0].providers.mintos, detail.dailyHistory[0]]) {
    assert.equal(row.valueCzk, 5000);
    assert.equal(row.contributedCzk, 10000);
    assert.equal(row.capitalAttributedCzk, 10000);
    assert.equal(row.profitCzk, null);
    assert.equal(row.returnPct, null);
  }
  assert.equal(detail.chart.cashFlows[0].totalCzk, 10000);
  assert.equal(detail.chart.cashFlows[0].performanceComplete, false);
  assert.deepEqual(stored(), before, "reading account history must not alter stored evidence or money");

  mintosAccount(db, completeMintos);
  const confirmed = stored();
  detail = getDetail();
  assert.equal(detail.performance.capitalHistoryComplete, true);
  assert.equal(detail.chart.points[0].coverage.performanceComplete, true);
  assert.equal(detail.chart.cashFlows[0].performanceComplete, true);
  for (const row of [detail.chart.points[0].total, detail.chart.points[0].providers.mintos, detail.dailyHistory[0]]) {
    assert.equal(row.valueCzk, 5000);
    assert.equal(row.contributedCzk, 10000);
    assert.equal(row.profitCzk, -5000);
    assert.equal(row.returnPct, -50);
  }
  assert.deepEqual(stored(), confirmed);
});

test("complete Mintos history still honors the date of an unresolved capital flow in account history", t => {
  const { db, getDetail } = fixture(t);
  mintosAccount(db, completeMintos);
  const now = db.prepare("SELECT updated_at FROM accounts").get().updated_at;
  const earlier = db.prepare("SELECT occurred_at FROM transactions").get().occurred_at;
  const gap = new Date((Date.parse(now) + Date.parse(earlier)) / 2);
  const beforeGap = new Date(gap.getTime() - 86400_000).toISOString();
  db.prepare("INSERT INTO snapshots (account_id,recorded_at,total_value_czk,quality) VALUES ('wallet',?,5000,'verified')").run(beforeGap);
  db.prepare(`INSERT INTO transactions
    (id,account_id,provider,kind,occurred_at,amount,amount_czk,flow_scope,raw_json)
    VALUES ('gap','wallet','mintos','deposit',?,0,NULL,'unclassified','{}')`).run(gap.toISOString());
  db.prepare(`INSERT INTO transactions
    (id,account_id,provider,kind,occurred_at,amount,amount_czk,flow_scope,raw_json)
    VALUES ('withdrawal','wallet','mintos','withdrawal',?,-100,-100,'external','{}')`).run(now);
  const detail = getDetail();
  assert.equal(detail.performance.capitalHistoryComplete, true);
  assert.equal(detail.performance.unclassifiedFlowCount, 1);
  assert.equal(detail.performance.estimatedProfitCzk, null);
  assert.deepEqual(detail.chart.points.map(point => point.coverage.performanceComplete), [true, false]);
  assert.deepEqual(detail.chart.points.map(point => point.total.valueCzk), [5000, 5000]);
  assert.deepEqual(detail.chart.points.map(point => point.total.contributedCzk), [10000, 9900]);
  assert.deepEqual(detail.chart.points.map(point => point.total.profitCzk), [-5000, null]);
  assert.deepEqual(detail.dailyHistory.map(row => row.profitCzk), [-5000, null]);
  assert.deepEqual(detail.dailyHistory.map(row => row.returnPct), [-50, null]);
  assert.deepEqual(detail.chart.cashFlows.map(point => point.totalCzk), [10000, 9900]);
  assert.deepEqual(detail.chart.cashFlows.map(point => point.performanceComplete), [true, false]);
});

function trading212Account(db, reconstruction) {
  db.prepare("UPDATE accounts SET provider='trading212',type='brokerage',total_value_czk=2000,cash_value_czk=2000,invested_value_czk=0,raw_json=?")
    .run(JSON.stringify({ financeOsHistoricalReconstruction: reconstruction }));
  db.exec("UPDATE transactions SET provider='trading212',amount=1000,amount_czk=1000");
  db.exec("UPDATE snapshots SET total_value_czk=2000,cash_value_czk=2000,invested_value_czk=0");
}
function trading212State(db, overrides = {}) {
  const values = {
    card_account_id: "wallet",
    "history_v3:orders:complete": "true",
    "history_v3:dividends:complete": "true",
    "history_v3:cash:complete": "true",
    card_export_backfill_version: "v3",
    card_export_backfill_complete_v3: "true",
    card_export_backfill_end_v3: "2015-01-01T00:00:00.000Z",
    ...overrides,
  };
  db.exec("DELETE FROM provider_sync_state WHERE provider='trading212'");
  for (const [key, value] of Object.entries(values)) {
    if (value !== null) db.prepare("INSERT INTO provider_sync_state (provider,key,value) VALUES ('trading212',?,?)").run(key, value);
  }
}
function financialEvidence(db) {
  return Object.fromEntries(["accounts", "transactions", "snapshots", "holdings", "assets", "provider_sync_state"].map(table =>
    [table, db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all().map(row => ({ ...row }))]));
}
function assertTrading212CurrentUnknown(data) {
  for (const row of [data.accounts[0], data.totals]) {
    assert.equal(row.currentValueCzk, 2000);
    assert.equal(row.netContributedCzk, 1000);
    assert.equal(row.unclassifiedFlowCount, 0, "missing pages are independent of classified rows already stored");
    assert.equal(row.performanceStatus, "partial");
    assert.equal(row.estimatedProfitCzk, null);
    assert.equal(row.simpleReturnPct, null);
    assert.equal(row.xirrPct, null);
  }
  assert.equal(data.accounts[0].valuationComplete, true);
  assert.equal(data.accounts[0].capitalHistoryComplete, false);
  assert.equal(data.totals.incompleteValuationCount, 0);
  assert.equal(data.totals.incompleteHistoryCount, 1);
}

test("an incomplete Trading212 cash traversal cannot manufacture current account or portfolio profit", t => {
  const { db, getPerformanceData, getDetail, getHistory } = fixture(t);
  trading212Account(db, { transactionHistoryComplete: false, cashHistoryComplete: false });
  trading212State(db, { "history_v3:cash:cursor": "/api/v0/equity/history/transactions?cursor=older" });
  const before = financialEvidence(db);
  const data = getPerformanceData();
  console.log("Synthetic Trading212 pending cash history:", JSON.stringify({
    currentValueCzk: data.accounts[0].currentValueCzk,
    retainedDepositsCzk: data.accounts[0].depositsCzk,
    capitalHistoryComplete: data.accounts[0].capitalHistoryComplete,
    estimatedProfitCzk: data.accounts[0].estimatedProfitCzk,
    simpleReturnPct: data.accounts[0].simpleReturnPct,
    xirrPct: data.accounts[0].xirrPct,
  }));
  assertTrading212CurrentUnknown(data);
  assert.equal(getDetail().performance.estimatedProfitCzk, null);
  getHistory();
  assert.deepEqual(financialEvidence(db), before, "analytical reads must not change provider evidence or money");

  // Finish the actual missing capital history: the older owner deposit arrives,
  // both cursors are absent, all API/export traversals and reconstruction agree.
  const earlier = db.prepare("SELECT occurred_at FROM transactions").get().occurred_at;
  db.prepare("INSERT INTO transactions (id,account_id,provider,kind,occurred_at,amount,amount_czk,flow_scope,raw_json) VALUES ('older','wallet','trading212','deposit',?,1000,1000,'external','{}')")
    .run(new Date(Date.parse(earlier) - 86400_000).toISOString());
  db.prepare("UPDATE accounts SET raw_json=?").run(JSON.stringify({
    financeOsHistoricalReconstruction: { transactionHistoryComplete: true, cashHistoryComplete: true },
  }));
  trading212State(db);
  const completed = financialEvidence(db);
  const result = getPerformanceData();
  for (const row of [result.accounts[0], result.totals]) {
    assert.equal(row.currentValueCzk, 2000);
    assert.equal(row.netContributedCzk, 2000);
    assert.equal(row.performanceStatus, "complete");
    assert.equal(row.estimatedProfitCzk, 0);
    assert.equal(row.simpleReturnPct, 0);
    assert.ok(Math.abs(row.xirrPct) < 0.0001);
  }
  const detail = getDetail();
  assert.equal(detail.performance.capitalHistoryComplete, true);
  assert.equal(detail.dailyHistory[0].profitCzk, 0);
  assert.equal(detail.dailyHistory[0].returnPct, 0);
  assert.equal(detail.chart.cashFlows.at(-1).performanceComplete, true);
  const history = getHistory();
  assert.equal(history.points[0].total.profitCzk, 0);
  assert.equal(history.points[0].coverage.performanceComplete, true);
  assert.equal(history.cashFlows.at(-1).performanceComplete, true);
  assert.deepEqual(financialEvidence(db), completed);
});

test("Trading212 daily and portfolio histories preserve known values while capital pages remain missing", t => {
  const { db, getDetail, getHistory } = fixture(t);
  trading212Account(db, { transactionHistoryComplete: false, cashHistoryComplete: false });
  trading212State(db, { "history_v3:cash:cursor": "/api/v0/equity/history/transactions?cursor=older" });
  const before = financialEvidence(db);
  const detail = getDetail();
  const history = getHistory();
  assert.equal(detail.chart.points[0].coverage.complete, true, "the current verified price remains known");
  assert.equal(detail.chart.points[0].coverage.performanceComplete, false);
  assert.equal(detail.chart.cashFlows[0].performanceComplete, false);
  assert.equal(history.points[0].coverage.complete, true);
  assert.equal(history.points[0].coverage.performanceComplete, false);
  assert.equal(history.cashFlows[0].performanceComplete, false);
  for (const row of [
    detail.dailyHistory[0], detail.chart.points[0].total, detail.chart.points[0].providers.trading212,
    history.points[0].total, history.points[0].providers.trading212,
  ]) {
    assert.equal(row.valueCzk, 2000);
    assert.equal(row.contributedCzk, 1000);
    assert.equal(row.profitCzk, null);
    assert.equal(row.returnPct, null);
  }
  assert.deepEqual(financialEvidence(db), before);
});

test("current Trading212 cursors invalidate stale reconstructed completion evidence", t => {
  const { db, getPerformanceData } = fixture(t);
  trading212Account(db, { transactionHistoryComplete: true, cashHistoryComplete: true });
  for (const cursorKey of ["orders", "dividends", "cash"].flatMap(stream =>
    ["cursor", "recent_cursor"].map(kind => "history_v3:" + stream + ":" + kind))) {
    trading212State(db, { [cursorKey]: "/api/v0/equity/history/transactions?cursor=pending" });
    const before = financialEvidence(db);
    assertTrading212CurrentUnknown(getPerformanceData());
    assert.deepEqual(financialEvidence(db), before);
  }
});


test("Trading212 capital history requires positive account-bound API and CSV coverage", t => {
  const { db, getPerformanceData, getHistory } = fixture(t);
  const completedRaw = { transactionHistoryComplete: true, cashHistoryComplete: true };
  const scenarios = [
    { name: "legacy rows with no state", emptyState: true },
    { name: "CSV-only rows have no independent completeness declaration", overrides: {
      "history_v3:orders:complete": null, "history_v3:dividends:complete": null, "history_v3:cash:complete": null,
    } },
    { name: "new API account without completed export coverage", overrides: {
      card_export_backfill_version: null, card_export_backfill_complete_v3: null, card_export_backfill_end_v3: null,
    } },
    { name: "another broker account owns the coverage", overrides: { card_account_id: "another-account" } },
    { name: "legacy global coverage has no account binding", overrides: { card_account_id: null } },
    { name: "unfinished orders stream", overrides: { "history_v3:orders:complete": "false" } },
    { name: "unfinished dividends stream", overrides: { "history_v3:dividends:complete": "false" } },
    { name: "unfinished cash stream", overrides: { "history_v3:cash:complete": null } },
    { name: "an empty stored cursor is invalid evidence", overrides: { "history_v3:cash:cursor": "" } },
    { name: "an empty recent cursor is invalid evidence", overrides: { "history_v3:cash:recent_cursor": "" } },
    { name: "old CSV backfill marker", overrides: { card_export_backfill_version: "v2" } },
    { name: "CSV marker without a completed window chain", overrides: { card_export_backfill_end_v3: "2020-01-01T00:00:00.000Z" } },
    { name: "explicit transaction reconstruction gap", raw: { transactionHistoryComplete: false, cashHistoryComplete: true } },
    { name: "explicit cash reconstruction gap", raw: { transactionHistoryComplete: true, cashHistoryComplete: false } },
  ];
  for (const scenario of scenarios) {
    trading212Account(db, scenario.raw ?? completedRaw);
    trading212State(db, scenario.overrides);
    if (scenario.emptyState) db.exec("DELETE FROM provider_sync_state");
    const before = financialEvidence(db);
    const data = getPerformanceData();
    assert.equal(data.accounts[0].capitalHistoryComplete, false, scenario.name);
    assertTrading212CurrentUnknown(data);
    assert.equal(getHistory().points[0].coverage.performanceComplete, false, scenario.name);
    assert.deepEqual(financialEvidence(db), before, scenario.name);
  }

  // A fresh successful checkpoint is positive evidence even when a best-effort
  // price reconstruction has not produced raw metadata. Absence alone is not.
  trading212Account(db, undefined);
  trading212State(db);
  const before = financialEvidence(db);
  const data = getPerformanceData();
  assert.equal(data.accounts[0].capitalHistoryComplete, true);
  assert.equal(data.accounts[0].estimatedProfitCzk, 1000);
  assert.equal(data.totals.estimatedProfitCzk, 1000);
  assert.deepEqual(financialEvidence(db), before);
});

test("Trading212 history coverage does not change other providers or hide known portfolio values", t => {
  const { db, getPerformanceData, getHistory } = fixture(t);
  trading212Account(db, { transactionHistoryComplete: true, cashHistoryComplete: true });
  trading212State(db, { "history_v3:cash:recent_cursor": "/api/v0/equity/history/transactions?cursor=pending" });
  const now = db.prepare("SELECT updated_at FROM accounts").get().updated_at;
  const earlier = db.prepare("SELECT occurred_at FROM transactions").get().occurred_at;
  db.prepare("INSERT INTO accounts (id,provider,name,type,total_value_czk,realized_pnl_status,unrealized_pnl_status,updated_at,raw_json) VALUES ('exchange','kraken','Synthetic complete exchange','crypto',500,'unknown','unknown',?,'{}')").run(now);
  db.prepare("INSERT INTO transactions (id,account_id,provider,kind,occurred_at,amount,amount_czk,flow_scope,raw_json) VALUES ('exchange-deposit','exchange','kraken','deposit',?,400,400,'external','{}')").run(earlier);
  db.prepare("INSERT INTO snapshots (account_id,recorded_at,total_value_czk,quality) VALUES ('exchange',?,500,'verified')").run(now);
  const before = financialEvidence(db);
  const data = getPerformanceData();
  const exchange = data.accounts.find(row => row.id === "exchange");
  assert.equal(exchange.capitalHistoryComplete, true);
  assert.equal(exchange.estimatedProfitCzk, 100);
  assert.equal(exchange.simpleReturnPct, 25);
  assert.equal(data.totals.currentValueCzk, 2500);
  assert.equal(data.totals.netContributedCzk, 1400);
  assert.equal(data.totals.incompleteHistoryCount, 1);
  assert.equal(data.totals.estimatedProfitCzk, null);
  const history = getHistory();
  assert.equal(history.points[0].providers.kraken.profitCzk, 100);
  assert.equal(history.points[0].providers.trading212.profitCzk, null);
  assert.equal(history.points[0].total.valueCzk, 2500);
  assert.equal(history.points[0].total.contributedCzk, 1400);
  assert.equal(history.points[0].total.profitCzk, null);
  assert.deepEqual(financialEvidence(db), before);
});

test("positive Trading212 checkpoints cannot override an unresolved owner flow", t => {
  const { db, getPerformanceData, getDetail } = fixture(t);
  trading212Account(db, { transactionHistoryComplete: true, cashHistoryComplete: true });
  trading212State(db);
  db.exec("UPDATE transactions SET amount_czk=NULL");
  const now = db.prepare("SELECT updated_at FROM accounts").get().updated_at;
  db.prepare("INSERT INTO transactions (id,account_id,provider,kind,occurred_at,amount,amount_czk,flow_scope,raw_json) VALUES ('known-withdrawal','wallet','trading212','withdrawal',?,-50,-50,'external','{}')").run(now);
  const before = financialEvidence(db);
  const data = getPerformanceData();
  assert.equal(data.accounts[0].capitalHistoryComplete, true);
  assert.equal(data.accounts[0].unclassifiedFlowCount, 1);
  assert.equal(data.accounts[0].estimatedProfitCzk, null);
  assert.equal(data.totals.estimatedProfitCzk, null);
  const detail = getDetail();
  assert.equal(detail.dailyHistory[0].valueCzk, 2000);
  assert.equal(detail.dailyHistory[0].profitCzk, null);
  assert.equal(detail.chart.cashFlows[0].performanceComplete, false);
  assert.deepEqual(financialEvidence(db), before);
});

test("daily market balances expire independently of new deposits and other providers", t => {
  const { db, getHistory } = fixture(t);
  db.exec(`
    UPDATE accounts SET provider='kraken',raw_json='{}';
    UPDATE transactions SET provider='kraken',occurred_at='2025-01-01',amount_czk=1000;
    UPDATE snapshots SET recorded_at='2025-01-01',total_value_czk=1050;
    INSERT INTO transactions(id,account_id,provider,kind,occurred_at,amount_czk,flow_scope)
      VALUES ('cash2','wallet','kraken','deposit','2025-01-02',700,'external');
    INSERT INTO accounts(id,provider,type,updated_at,raw_json) VALUES ('b','other','brokerage','2025-01-05','{}');
    INSERT INTO snapshots(account_id,recorded_at,total_value_czk,quality) VALUES
      ('b','2025-01-01',300,'verified'),('b','2025-01-02',310,'verified'),
      ('b','2025-01-03',310,'verified'),('b','2025-01-04',310,'verified'),
      ('b','2025-01-05',310,'verified'),('wallet','2025-01-03',1600,'partial'),
      ('wallet','2025-01-05',1850,'reconstructed');
  `);
  const {points, cashFlows} = getHistory();
  assert.deepEqual(points.map(p => p.total.valueCzk), [1350,null,null,null,2160]);
  assert.deepEqual(points.map(p => p.providers.kraken.profitCzk), [50,null,null,null,150]);
  assert.deepEqual(points.map(p => p.total.estimatedValueCzk), [null,null,1910,null,null]);
  assert.deepEqual(points[1].coverage.missingProviders, ["kraken"]);
  assert.equal(points[1].total.contributedCzk, 1700);
  assert.equal(cashFlows.at(-1).totalCzk, 1700);
  assert.equal(points[1].total.profitCzk, null);
  assert.equal(points[4].total.profitCzk,460);
});

test("Trading 212 Invest to CFD changes tracked capital, never owner deposits or trading profit", t => {
  const { db, getDetail, getPerformanceData, getHistory, report } = fixture(t);
  trading212Account(db, {});
  trading212State(db);
  db.exec(`
    UPDATE transactions SET amount_czk=2500;
    INSERT INTO transactions(id,account_id,provider,kind,category,occurred_at,amount_czk,flow_scope)
    SELECT 'out',id,provider,'transfer','internal_transfer:cfd',updated_at,-500,'internal' FROM accounts;
    INSERT INTO transactions(id,account_id,provider,kind,category,occurred_at,amount_czk,flow_scope)
    SELECT 'fx',id,provider,'transfer','currency_conversion',updated_at,-450,'internal' FROM accounts;
  `);
  for (const [explicit, expected] of [[null,0],[-550,50]]) {
    db.prepare("UPDATE transactions SET transfer_value_czk=? WHERE id='out'").run(explicit);
    const history = getHistory(), point = history.points[0];
    assert.equal(history.cashFlows.at(-1).totalCzk, 2500);
    assert.equal(point.providers.trading212.profitCzk,expected);
    assert.equal(point.total.profitCzk,expected);
    assert.equal(getDetail().dailyHistory[0].profitCzk,expected);
    assert.equal(getPerformanceData().totals.estimatedProfitCzk,expected);
    assert.equal(getPerformanceData().totals.netContributedCzk,2500);
    const data = report();
    assert.equal(data.summary.capitalForPnlCzk,2000-expected);
    assert.equal(data.monthlyCapitalFlows.at(-1).portfolioTransfersCzk,-500-expected);
    assert.equal(data.snapshots.at(-1).valueCzk,2000);
  }
  db.exec("UPDATE transactions SET transfer_value_czk=NULL,amount_czk=NULL WHERE id='out'");
  assert.equal(getHistory().points[0].total.profitCzk,null);
  assert.equal(getHistory().points[0].providers.trading212.profitCzk,null);
  assert.equal(getPerformanceData().totals.estimatedProfitCzk,null);
  assert.equal(report().summary.unresolvedWalletTransferCount,1);
});

test("a known outgoing wallet basis supports Kraken alone until the owned destination is reconciled", t => {
  const {db, getDetail, getHistory} = fixture(t);
  db.exec(`
    UPDATE accounts SET provider='kraken',raw_json='{}';
    UPDATE transactions SET provider='kraken';
    INSERT INTO transactions(id,account_id,provider,kind,occurred_at,transfer_value_czk,flow_scope)
    SELECT 'move',id,provider,'transfer',updated_at,-5500,'unclassified' FROM accounts;
  `);
  const point = getHistory().points[0];
  assert.equal(point.providers.kraken.profitCzk,500);
  assert.equal(getDetail().dailyHistory[0].profitCzk,500);
  assert.equal(point.total.valueCzk,null);
  assert.equal(point.total.profitCzk,null);
  assert.equal(point.total.contributedCzk,10000);
});

test("a later same-day deposit invalidates the early capture until a new sync", t=>{
  const {db,getHistory,getDetail}=fixture(t);
  db.exec(`
    UPDATE accounts SET provider='kraken',raw_json='{}';
    UPDATE transactions SET provider='kraken',occurred_at='2025-01-01T18:00:00Z';
    UPDATE snapshots SET recorded_at='2025-01-01',raw_json='{"capturedAt":"2025-01-01T08:00:00Z"}';
  `);
  assert.equal(getHistory().points[0].total.valueCzk,null);
  assert.equal(getDetail().dailyHistory[0].profitCzk,null);
  assert.match(getDetail().dailyHistory[0].explanation,/další pohyb/);
  db.exec(`UPDATE snapshots SET raw_json='{"capturedAt":"2025-01-01T19:00:00Z"}'`);
  assert.equal(getHistory().points[0].total.profitCzk,-5000);
  assert.equal(getDetail().dailyHistory[0].profitCzk,-5000);
});

test("legacy Trading 212 evidence never paints a partial position subtotal as an account crash", t=>{
  const {db,getHistory,getDetail}=fixture(t);
  trading212Account(db, {});
  trading212State(db);
  db.exec(`UPDATE snapshots SET source='reconstructed',quality='reconstructed',
    raw_json='{"openingCashResidualCzk":35}'`);
  assert.equal(getHistory().points[0].total.profitCzk,null);
  assert.equal(getDetail().chart.points[0].total.estimatedValueCzk,2000);
  db.exec(`UPDATE snapshots SET raw_json='{"missingPrices":["XYZ"]}'`);
  assert.equal(getHistory().points[0].total.estimatedValueCzk,null);
  assert.equal(getDetail().chart.points[0].total.estimatedValueCzk,null);
  assert.match(getDetail().dailyHistory[0].explanation,/XYZ/);
});
