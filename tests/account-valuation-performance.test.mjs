import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { readAccountPerformanceFlows } from "../lib/server/account-performance-flows.ts";
import { hasCompleteAccountValuation } from "../lib/shared/account-valuation.ts";
import { hasCompleteMintosHistory } from "../lib/shared/mintos-statement-coverage.ts";
import { buildDailyContributionLedger, indexHistoryAccounts, historyProviderCoverage } from "../lib/shared/history-timeline.ts";
import { solveXirr } from "../lib/shared/xirr.ts";
import { PORTFOLIO_FLOW_GAP, VALID_CZK, VALID_TRANSFER_CZK } from "../lib/server/performance-flow-gaps.ts";
import { isPerformanceExternalRewardCategory } from "../lib/investown-semantics.mjs";

// Exercise the actual production calculations against SQLite without importing
// the application singleton. AST selection handles both LF and Windows CRLF,
// multiline imports and type declarations without initializing a user's data.
const source = readFileSync(new URL("../lib/server/analytics.ts", import.meta.url), "utf8");
function compileCalculation(text) {
  const wanted = new Set([
    "num", "pnlIsKnown", "pnlValue", "parseRawObject", "isoDate", "nextIsoDate",
    "isExternalRewardCategory", "ownerCapitalDelta", "transactionAccountingDate",
    "accountDataFreshness", "hasCompleteAccountCapitalHistory", "historyMetric",
    "getPortfolioHistoryChartData", "calculateAccountPerformanceRows", "getPerformanceData",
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
    "solveXirr", "PORTFOLIO_FLOW_GAP", "VALID_CZK", "VALID_TRANSFER_CZK", "isPerformanceExternalRewardCategory",
    "buildDailyContributionLedger", "indexHistoryAccounts", "historyProviderCoverage",
    outputText + "\nreturn { getPerformanceData, getPortfolioHistoryChartData };",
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
      realized_pnl_status TEXT, unrealized_pnl_status TEXT, updated_at TEXT, raw_json TEXT
    );
    CREATE TABLE transactions (
      account_id TEXT, provider TEXT, kind TEXT, category TEXT, occurred_at TEXT,
      amount_czk REAL, transfer_value_czk REAL, flow_scope TEXT, raw_json TEXT
    );
    CREATE TABLE snapshots (
      account_id TEXT, recorded_at TEXT, total_value_czk REAL, quality TEXT
    );
  `);
  const now = new Date().toISOString();
  db.prepare("INSERT INTO accounts VALUES ('wallet','phantom','Synthetic wallet','crypto',5000,0,0,'unknown','unknown',?,?)")
    .run(now, JSON.stringify({ valuationStatus: "partial", unpricedMints: ["unpriced"] }));
  const earlier = new Date(Date.now() - 365.2425 * 86400_000).toISOString();
  db.prepare("INSERT INTO transactions VALUES ('wallet','phantom','deposit',NULL,?,10000,NULL,'external','{}')").run(earlier);
  db.prepare("INSERT INTO snapshots VALUES ('wallet',?,5000,'verified')").run(now);
  const calculations = loader(
    () => db, readAccountPerformanceFlows, hasCompleteAccountValuation, hasCompleteMintosHistory,
    solveXirr, PORTFOLIO_FLOW_GAP, VALID_CZK, VALID_TRANSFER_CZK, isPerformanceExternalRewardCategory,
    buildDailyContributionLedger, indexHistoryAccounts, historyProviderCoverage,
  );
  return {
    db, getPerformanceData: calculations.getPerformanceData,
    getHistory: () => calculations.getPortfolioHistoryChartData(db),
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
