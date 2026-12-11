import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {hasCompleteAccountValuation} from "../lib/shared/account-valuation.ts";
import {recordCurrentAccountSnapshot, repairLegacyPhantomSnapshotQuality} from "../lib/server/account-snapshots.ts";

const complete = {valuationStatus: "complete", unpricedMints: []};
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE accounts(
    id TEXT PRIMARY KEY, provider TEXT, raw_json TEXT, total_value_czk REAL,
    cash_value_czk REAL, invested_value_czk REAL
  );
  CREATE TABLE snapshots(
    account_id TEXT, recorded_at TEXT, total_value_czk REAL, cash_value_czk REAL,
    invested_value_czk REAL, source TEXT, quality TEXT, raw_json TEXT,
    UNIQUE(account_id, recorded_at)
  )`);
  const add = (id, provider, raw, value = 100) => db.prepare(
    "INSERT INTO accounts VALUES (?,?,?, ?,0,?)",
  ).run(id, provider, raw === null ? null : JSON.stringify(raw), value, value);
  const rows = () => db.prepare("SELECT * FROM snapshots ORDER BY account_id, recorded_at").all().map(row => ({...row}));
  return {db, add, rows};
}

test("Phantom requires explicit complete pricing evidence; known zero is independent of coverage", () => {
  for (const raw of [complete, JSON.stringify(complete)]) {
    assert.equal(hasCompleteAccountValuation("phantom", raw), true);
  }
  for (const raw of [null, undefined, "broken", "[]", "null", {},
    {valuationStatus: "complete"}, {valuationStatus: "complete", unpricedMints: ["token"]},
    {valuationStatus: "partial", unpricedMints: []},
    {valuationStatus: "pending-token-pricing", unpricedMints: []}]) {
    assert.equal(hasCompleteAccountValuation("phantom", raw), false);
  }
  for (const provider of ["trading212", "kraken", "manual", "mintos", "investown"]) {
    assert.equal(hasCompleteAccountValuation(provider, null), true);
  }
});

test("recorded values retain partial token coverage, including replacement during the same day", t => {
  const {db, add, rows} = fixture(t);
  add("wallet", "phantom", complete);
  recordCurrentAccountSnapshot(db, "wallet", "2026-12-01T10:00:00.000Z");
  assert.equal(rows()[0].quality, "verified");
  db.prepare("UPDATE accounts SET raw_json=?,total_value_czk=80,invested_value_czk=80 WHERE id='wallet'")
    .run(JSON.stringify({valuationStatus: "partial", unpricedMints: ["token"]}));
  recordCurrentAccountSnapshot(db, "wallet", "2026-12-01T11:00:00.000Z");
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].total_value_czk, 80);
  assert.equal(rows()[0].quality, "partial");
  assert.deepEqual(JSON.parse(rows()[0].raw_json), {
    source: "provider-current", capturedAt: "2026-12-01T11:00:00.000Z", valuationStatus: "partial",
  });
  assert.ok(!rows()[0].raw_json.includes("unpricedMints"), "private token identities are not copied");
  db.prepare("UPDATE accounts SET raw_json=?,total_value_czk=0,invested_value_czk=0 WHERE id='wallet'")
    .run(JSON.stringify(complete));
  recordCurrentAccountSnapshot(db, "wallet", "2026-12-02T10:00:00.000Z");
  assert.equal(rows()[1].quality, "verified");
  assert.equal(rows()[1].total_value_czk, 0);
  assert.equal(rows()[0].quality, "partial", "later completeness does not rewrite a prior partial day");
});

test("missing Phantom evidence is partial; other providers and missing accounts retain behavior", t => {
  const {db, add, rows} = fixture(t);
  add("unknown-wallet", "phantom", null);
  add("broker", "trading212", null);
  recordCurrentAccountSnapshot(db, "unknown-wallet", "2026-12-01T10:00:00.000Z");
  recordCurrentAccountSnapshot(db, "broker", "2026-12-01T10:00:00.000Z");
  recordCurrentAccountSnapshot(db, "missing", "2026-12-01T10:00:00.000Z");
  assert.equal(rows().length, 2);
  assert.equal(rows().find(row => row.account_id === "unknown-wallet").quality, "partial");
  assert.equal(rows().find(row => row.account_id === "broker").quality, "verified");
});

test("legacy Phantom snapshots become estimates without changing values or unrelated evidence", t => {
  const {db, add, rows} = fixture(t);
  add("wallet", "phantom", complete);
  add("broker", "trading212", null);
  const insert = db.prepare("INSERT INTO snapshots VALUES (?,?,100,0,100,?,?,?)");
  for (const [date, source, quality, raw] of [
    ["2026-01-01", "provider", "verified", null],
    ["2026-01-02", "provider", "verified", "broken"],
    ["2026-01-03", "provider", "verified", '{"source":"provider-current"}'],
    ["2026-01-04", "provider", "verified", '{"valuationStatus":"partial"}'],
    ["2026-01-05", "provider", "verified", '{"valuationStatus":"complete"}'],
    ["2026-01-06", "reconstructed", "reconstructed", null],
    ["2026-01-07", "provider", "partial", null],
  ]) insert.run("wallet", date, source, quality, raw);
  insert.run("broker", "2026-01-01", "provider", "verified", null);
  const before = rows();
  repairLegacyPhantomSnapshotQuality(db);
  const after = rows();
  for (const row of after) {
    const original = before.find(value => value.account_id === row.account_id && value.recorded_at === row.recorded_at);
    const downgrade = row.account_id === "wallet" && row.recorded_at <= "2026-01-04";
    assert.deepEqual(row, {...original, quality: downgrade ? "partial" : original.quality});
  }
  repairLegacyPhantomSnapshotQuality(db);
  assert.deepEqual(rows(), after, "legacy repair is idempotent");
});
