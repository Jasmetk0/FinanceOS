import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { assessMintosStatementCoverage, hasCompleteMintosHistory } from "../lib/shared/mintos-statement-coverage.ts";
import { hasCompleteAccountValuation } from "../lib/shared/account-valuation.ts";
import { repairLegacyMintosHistoryEvidence } from "../lib/server/mintos-history-evidence.ts";

const movement = (kind, amount, principalDelta = 0, isin = "") => ({ kind, amount, principalDelta, isin });
const fullRows = [
  movement("deposit", 100), movement("transfer", -80, 80, "ISIN-A"),
  movement("interest", 5, 0, "ISIN-A"), movement("transfer", 20, -20, "ISIN-A"),
];
const evidence = (overrides = {}) => assessMintosStatementCoverage({
  native: true, historyCoverage: "complete-from-inception", continuityOk: true,
  openingCash: 0, unknownTypes: [], rows: fullRows, ...overrides,
});
const complete = {
  imported: true, importMode: "mintos-native-cs", lifetimeComplete: true,
  historyCoverageVersion: 1, historyCoverage: "complete-from-inception",
  historyCoverageReason: null, valuationStatus: "complete", currentValueSource: "complete-statement",
};

test("zero opening wallet cash, or a deposit, cannot establish account inception", () => {
  for (const rows of [[movement("interest", 5, 0, "ISIN-A")], [movement("deposit", 5)], fullRows]) {
    const result = evidence({ historyCoverage: undefined, rows });
    assert.equal(result.lifetimeComplete, false);
    assert.equal(result.historyCoverageReason, "confirmation-required");
  }
  assert.equal(evidence({ rows: [movement("interest", 5, 0, "ISIN-A")] }).lifetimeComplete, false);
});

test("explicit inception declaration still requires supported complete principal evidence", () => {
  assert.equal(evidence().lifetimeComplete, true);
  assert.equal(evidence({ rows: [] }).historyCoverageReason, "balance-only");
  assert.equal(evidence({ native: false }).historyCoverageReason, "native-required");
  assert.equal(evidence({ openingCash: 20 }).historyCoverageReason, "opening-cash-unknown");
  assert.equal(evidence({ continuityOk: false }).lifetimeComplete, false);
  assert.equal(evidence({ unknownTypes: ["Unrecognized transfer"] }).historyCoverageReason, "unsupported-types");
  assert.equal(evidence({ rows: [movement("deposit", 100), movement("transfer", -80, 80)] }).historyCoverageReason, "unidentified-principal");
  assert.equal(evidence({ rows: [movement("transfer", 10, -10, "ISIN-A"), ...fullRows] }).historyCoverageReason, "opening-principal-unknown");
  assert.equal(evidence({ rows: [...fullRows, movement("interest", 1, 0, "ISIN-B")] }).lifetimeComplete, false);
});

test("promotion-funded full accounts and interest after complete principal return remain valid", () => {
  assert.equal(evidence({ rows: [
    movement("income", 10), movement("transfer", -10, 10, "ISIN-A"),
    movement("transfer", 10, -10, "ISIN-A"), movement("interest", 1, 0, "ISIN-A"),
  ] }).lifetimeComplete, true);
  assert.equal(evidence({ rows: [movement("income", 10)] }).lifetimeComplete, true);
});

test("known manual current total remains separate from partial investment history", () => {
  assert.equal(hasCompleteMintosHistory(complete), true);
  assert.equal(hasCompleteAccountValuation("mintos", complete), true);
  const partial = { ...complete, lifetimeComplete: false, historyCoverage: "partial", currentValueSource: "manual-total" };
  assert.equal(hasCompleteMintosHistory(partial), false);
  assert.equal(hasCompleteAccountValuation("mintos", partial), true);
  assert.equal(hasCompleteAccountValuation("mintos", { ...partial, valuationStatus: "partial" }), false);
  assert.equal(hasCompleteAccountValuation("mintos", { ...partial, currentValueSource: "complete-statement" }), false);
  assert.equal(hasCompleteAccountValuation("mintos", null), false);
  assert.equal(hasCompleteAccountValuation("mintos", { imported: true, importMode: "mintos-native-cs", lifetimeComplete: true, balanceMode: "manual-override" }), false);
  for (const raw of [
    { imported: true, importMode: "balance-only", balanceMode: "manual-override" },
    { imported: true, importMode: "mintos-native-cs", lifetimeComplete: false, balanceMode: "manual-override" },
  ]) assert.equal(hasCompleteAccountValuation("mintos", raw), true);
});

function fixture(t) {
  const db = new DatabaseSync(":memory:"); t.after(() => db.close());
  db.exec(`
    CREATE TABLE accounts(
      id TEXT PRIMARY KEY, provider TEXT, raw_json TEXT,
      total_value_czk REAL DEFAULT 1005, cash_value_czk REAL DEFAULT 5,
      invested_value_czk REAL DEFAULT 1000, realized_pnl_czk REAL DEFAULT 5,
      realized_pnl_status TEXT DEFAULT 'available', reconciliation_status TEXT DEFAULT 'reconciled'
    );
    CREATE TABLE snapshots(account_id TEXT, recorded_at TEXT, total_value_czk REAL, source TEXT, quality TEXT, raw_json TEXT);
    CREATE TABLE holdings(id TEXT PRIMARY KEY, account_id TEXT, market_value_czk REAL, raw_json TEXT);
    CREATE TABLE transactions(id TEXT PRIMARY KEY, account_id TEXT, amount REAL, raw_json TEXT);
  `);
  const add = (id, provider, raw) => {
    db.prepare("INSERT INTO accounts(id,provider,raw_json) VALUES (?,?,?)").run(id, provider, JSON.stringify(raw));
    db.prepare("INSERT INTO holdings VALUES (?,?,1000,?)").run(id, id, '{"original":"holding"}');
    db.prepare("INSERT INTO transactions VALUES (?,?,5,?)").run(id, id, '{"original":"transaction"}');
    for (const [source, quality] of [["provider", "verified"], ["provider", "partial"], ["reconstructed", "reconstructed"], ["manual", "verified"]]) {
      db.prepare("INSERT INTO snapshots VALUES (?, '2026-03-01', 1005,?,?,?)").run(id, source, quality, '{"original":"snapshot"}');
    }
  };
  const rows = table => db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all().map(row => ({ ...row }));
  const snapshot = () => Object.fromEntries(["accounts", "snapshots", "holdings", "transactions"].map(table => [table, rows(table)]));
  return { db, add, rows, snapshot };
}

test("legacy inferred lifetime claims become partial without changing a single financial value", (t) => {
  const { db, add, rows, snapshot } = fixture(t);
  const legacy = { imported: true, importMode: "mintos-native-cs", lifetimeComplete: true, openingCash: 0, derivedBookTotal: 5, statementRows: 1 };
  add("old", "mintos", legacy);
  add("new", "mintos", complete);
  add("balance", "mintos", { imported: true, importMode: "balance-only", lifetimeComplete: false });
  add("other", "trading212", legacy);
  const before = snapshot();
  repairLegacyMintosHistoryEvidence(db);
  const after = snapshot();
  assert.deepEqual(after.holdings, before.holdings);
  assert.deepEqual(after.transactions, before.transactions);
  for (const row of after.accounts) {
    const prior = before.accounts.find(value => value.id === row.id);
    if (row.id !== "old") { assert.deepEqual(row, prior); continue; }
    assert.deepEqual({ ...row, raw_json: prior.raw_json, realized_pnl_status: prior.realized_pnl_status, reconciliation_status: prior.reconciliation_status }, prior);
    assert.equal(row.realized_pnl_status, "partial");
    assert.equal(row.reconciliation_status, "unknown");
    const raw = JSON.parse(row.raw_json);
    assert.equal(raw.lifetimeComplete, false);
    assert.equal(raw.legacyLifetimeComplete, true);
    assert.equal(raw.historyCoverageReason, "legacy-unconfirmed-history");
    assert.equal(raw.derivedBookTotal, 5);
    assert.equal(raw.statementRows, 1);
    assert.equal(hasCompleteAccountValuation("mintos", raw), false);
  }
  assert.deepEqual(after.snapshots, before.snapshots.map(row => ({
    ...row, quality: row.account_id === "old" && row.source === "provider" && row.quality === "verified" ? "partial" : row.quality,
  })));
  repairLegacyMintosHistoryEvidence(db);
  assert.deepEqual(snapshot(), after);
  assert.equal(rows("accounts").length, 4);
});

test("legacy evidence repair rolls back account and snapshot flags together", (t) => {
  const { db, add, snapshot } = fixture(t);
  add("old", "mintos", { imported: true, importMode: "mintos-native-cs", lifetimeComplete: true });
  db.exec(`
    CREATE TRIGGER reject_downgrade BEFORE UPDATE ON snapshots
    BEGIN SELECT RAISE(ABORT, 'snapshot failure'); END;
    BEGIN;
  `);
  const before = snapshot();
  assert.throws(() => repairLegacyMintosHistoryEvidence(db), /snapshot failure/);
  assert.deepEqual(snapshot(), before);
  assert.equal(db.isTransaction, true);
  db.exec("ROLLBACK");
});
