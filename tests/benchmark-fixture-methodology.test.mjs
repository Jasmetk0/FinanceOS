import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { seedBenchmarkDatabase, BENCHMARK_FIXTURE_VERSION } from "../scripts/benchmark-fixture.mjs";
import { PROFILES } from "../scripts/benchmark-stats.mjs";
import { readAccountPerformanceFlows } from "../lib/server/account-performance-flows.ts";
import { solveXirr } from "../lib/shared/xirr.ts";

test("generic large benchmark retains all accounts, amounts and real XIRR flows without inventing broker coverage", t => {
  const dir = mkdtempSync(join(tmpdir(), "financeos-bench-methodology-"));
  const file = join(dir, "financeos.sqlite");
  const db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  db.exec(`
    CREATE TABLE connections(id TEXT PRIMARY KEY);
    CREATE TABLE accounts(
      id TEXT PRIMARY KEY,provider TEXT,external_id TEXT,name TEXT,type TEXT,currency TEXT,
      total_value_czk REAL,invested_value_czk REAL,cash_value_czk REAL,total_value REAL,invested_value REAL,cash_value REAL,
      realized_pnl_status TEXT,unrealized_pnl_status TEXT,updated_at TEXT);
    CREATE TABLE assets(id TEXT PRIMARY KEY,provider TEXT,external_id TEXT,symbol TEXT,name TEXT,asset_class TEXT,currency TEXT,listing_symbol TEXT);
    CREATE TABLE holdings(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,quantity REAL,current_price REAL,currency TEXT,
      market_value REAL,market_value_czk REAL,unrealized_pnl REAL,unrealized_pnl_czk REAL,updated_at TEXT);
    CREATE TABLE transactions(id TEXT PRIMARY KEY,provider TEXT,account_id TEXT,external_id TEXT,kind TEXT,occurred_at TEXT,
      currency TEXT,amount REAL,amount_czk REAL,asset_id TEXT,quantity REAL,price REAL,category TEXT,flow_scope TEXT,note TEXT,
      transfer_value_czk REAL,raw_json TEXT DEFAULT '{}');
    CREATE TABLE snapshots(account_id TEXT,recorded_at TEXT,total_value_czk REAL,cash_value_czk REAL,invested_value_czk REAL,source TEXT,quality TEXT);
    CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close REAL,currency TEXT,close_czk REAL,source TEXT,imported_at TEXT);
    CREATE TABLE provider_sync_state(provider TEXT,key TEXT,value TEXT);
  `);
  const counts = seedBenchmarkDatabase(file, PROFILES.large, "2026-12-11");
  assert.equal(BENCHMARK_FIXTURE_VERSION, "generic-brokerage-v2");
  assert.deepEqual(counts, {
    accounts: 8, assets: 400, holdings: 400, transactions: 50000, snapshots: 14600,
    asset_prices: 9000, providerCounts: { manual: 8 },
  });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM provider_sync_state").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE provider<>'manual'").get().n, 0);
  const totals = db.prepare(`SELECT
    SUM(CASE WHEN kind='deposit' THEN amount_czk ELSE 0 END) AS deposits,
    -SUM(CASE WHEN kind='withdrawal' THEN amount_czk ELSE 0 END) AS withdrawals,
    SUM(CASE WHEN kind='dividend' THEN amount_czk ELSE 0 END) AS dividends,
    -SUM(CASE WHEN kind='buy' THEN amount_czk ELSE 0 END) AS purchases,
    SUM(CASE WHEN kind='sell' THEN amount_czk ELSE 0 END) AS sales
    FROM transactions`).get();
  assert.deepEqual({ ...totals }, { deposits: 1000000, withdrawals: 250000, dividends: 500000, purchases: 3000000, sales: 500000 });
  assert.equal(db.prepare("SELECT SUM(total_value_czk) AS value FROM accounts").get().value, 800000);
  const flows = readAccountPerformanceFlows(db);
  assert.equal(flows.gaps.size, 0);
  assert.equal(flows.cash.size, 8);
  const all = [];
  for (const [id, rows] of flows.cash) {
    assert.equal(rows.length, 1250, id);
    assert.equal(rows.reduce((sum, row) => sum + row.amount_czk, 0), 93750);
    const dated = rows.map(row => ({ date: new Date(row.occurred_at),
      amount: row.kind === "deposit" ? -row.amount_czk : Math.abs(row.amount_czk) }));
    all.push(...dated);
    const result = solveXirr([...dated, { date: new Date("2026-12-11T12:00:00.000Z"), amount: 100000 }]);
    assert.ok(Number.isFinite(result) && result > 0, "Every account must exercise a real numerical XIRR");
  }
  const portfolio = solveXirr([...all, { date: new Date("2026-12-11T12:00:00.000Z"), amount: 800000 }]);
  assert.ok(Number.isFinite(portfolio) && portfolio > 0);
});

test("benchmark comparison rejects old methodology and mismatched provider counts", t => {
  const dir = mkdtempSync(join(tmpdir(), "financeos-bench-compare-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const beforePath = join(dir, "before.json"), afterPath = join(dir, "after.json");
  const report = {
    schemaVersion: 10, fixtureVersion: "generic-brokerage-v2", fixtureMethodology: "synthetic",
    fixtureAsOf: null, fixtureCalendarIso: null, browserEnabled: false, node: "fixture",
    platform: "fixture", arch: "fixture", cpu: "fixture", logicalCpus: 1, samples: 3,
    profiles: [{ profile: "large", counts: { accounts: 8, transactions: 50000, providerCounts: { manual: 8 } }, warm: {} }],
  };
  writeFileSync(beforePath, JSON.stringify(report));
  for (const [change, expected] of [
    [{ schemaVersion: 9, fixtureVersion: undefined }, /Incompatible benchmark environment: schemaVersion/],
    [{ fixtureVersion: "legacy-multi-trading212" }, /Incompatible benchmark environment: fixtureVersion/],
    [{ profiles: [{ ...report.profiles[0], counts: { ...report.profiles[0].counts, providerCounts: { trading212: 8 } } }] }, /Incompatible fixture: large/],
  ]) {
    writeFileSync(afterPath, JSON.stringify({ ...report, ...change }));
    const result = spawnSync(process.execPath, ["scripts/benchmark-compare.mjs", beforePath, afterPath], { encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, expected);
  }
});
