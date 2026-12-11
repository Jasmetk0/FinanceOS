import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { readAccountPerformanceFlows } from "../lib/server/account-performance-flows.ts";
import { hasCompleteAccountValuation } from "../lib/shared/account-valuation.ts";
import { solveXirr } from "../lib/shared/xirr.ts";
import { PORTFOLIO_FLOW_GAP, VALID_CZK, VALID_TRANSFER_CZK } from "../lib/server/performance-flow-gaps.ts";
import { isPerformanceExternalRewardCategory } from "../lib/investown-semantics.mjs";

// Exercise the production calculations against SQLite without importing the
// application singleton (which would initialize a user's database on import).
const source = readFileSync(new URL("../lib/server/analytics.ts", import.meta.url), "utf8");
const prefixEnd = source.indexOf("function getCombinedSnapshotSeries(");
const calculationStart = source.indexOf("function calculateAccountPerformanceRows(");
const calculationEnd = source.indexOf("/** Request-local inputs", calculationStart);
assert.ok(prefixEnd > 0 && calculationStart > prefixEnd && calculationEnd > calculationStart);
const calculation = source.slice(0, prefixEnd).replace(/^import .*\n/gm, "") +
  source.slice(calculationStart, calculationEnd).replace("export function getPerformanceData", "function getPerformanceData");
const { outputText } = ts.transpileModule(calculation, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const loadCalculation = new Function(
  "getDb", "readAccountPerformanceFlows", "hasCompleteAccountValuation", "solveXirr",
  "PORTFOLIO_FLOW_GAP", "VALID_CZK", "VALID_TRANSFER_CZK", "isPerformanceExternalRewardCategory",
  outputText.replace(/export \{\};?/g, "") + "\nreturn getPerformanceData;",
);

function fixture(t) {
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
      amount_czk REAL, transfer_value_czk REAL, flow_scope TEXT
    );
  `);
  db.prepare("INSERT INTO accounts VALUES ('wallet','phantom','Synthetic wallet','crypto',5000,0,0,'unknown','unknown',?,?)")
    .run(new Date().toISOString(), JSON.stringify({ valuationStatus: "partial", unpricedMints: ["unpriced"] }));
  const earlier = new Date(Date.now() - 365.2425 * 86400_000).toISOString();
  db.prepare("INSERT INTO transactions VALUES ('wallet','phantom','deposit',NULL,?,10000,NULL,'external')").run(earlier);
  const getPerformanceData = loadCalculation(
    () => db, readAccountPerformanceFlows, hasCompleteAccountValuation, solveXirr,
    PORTFOLIO_FLOW_GAP, VALID_CZK, VALID_TRANSFER_CZK, isPerformanceExternalRewardCategory,
  );
  return { db, getPerformanceData };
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
    assert.equal(data.totals.incompleteValuationCount, 1);
    assert.equal(data.totals.staleValuationCount, 0);
    for (const row of [data.accounts[0], data.totals]) {
      assert.equal(row.currentValueCzk, 5000); // known priced subset is retained
      assert.equal(row.netContributedCzk, 10000);
      assert.equal(row.performanceStatus, "partial");
      assert.equal(row.estimatedProfitCzk, null);
      assert.equal(row.simpleReturnPct, null);
      assert.equal(row.xirrPct, null);
    }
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
