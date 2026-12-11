import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  parseKrakenExtendedBalances, readKrakenTickerPrice,
  requireFiniteKrakenValuation, validateKrakenTrade,
} from "../lib/shared/kraken-snapshot-guard.mjs";
import { commitKrakenSync } from "../lib/server/kraken-sync-commit.ts";

test("BalanceEx keeps valid signed values, buckets and optional zero fields", () => {
  const values = parseKrakenExtendedBalances({
    ZEUR: { balance: "-10.5", hold_trade: "2", credit: "20", credit_used: "1" },
    XXBT: "0.5",
    "ETH.F": { balance: 2 },
    "SOL.B": { balance: "3" },
  });
  assert.deepEqual(values.get("ZEUR"), {
    balance: -10.5, holdTrade: 2, credit: 20, creditUsed: 1, available: 6.5, bucket: "spot",
  });
  assert.equal(values.get("XXBT").balance, 0.5);
  assert.equal(values.get("ETH.F").bucket, "auto_rewards");
  assert.equal(values.get("SOL.B").bucket, "yield_bearing");
  assert.equal(parseKrakenExtendedBalances({}).size, 0);
});

test("malformed supplied balances cannot become zero and delete prior holdings", () => {
  for (const raw of [null, [], "", 0, { " ": "1" }, { BTC: {} }, { BTC: [] }]) {
    assert.throws(() => parseKrakenExtendedBalances(raw), /invalid balance/);
  }
  for (const value of ["", " ", "not-a-number", "Infinity", Infinity, NaN, null, false, [], {}]) {
    assert.throws(() => parseKrakenExtendedBalances({ BTC: { balance: value } }), /invalid balance/);
    for (const field of ["hold_trade", "credit", "credit_used"]) {
      assert.throws(() => parseKrakenExtendedBalances({ BTC: { balance: "1", [field]: value } }), /invalid balance/);
    }
  }
  assert.throws(() => parseKrakenExtendedBalances({ BTC: { balance: 1e308, credit: 1e308 } }), /invalid balance/);
});

test("unavailable, ambiguous and nonpositive market quotes do not become zero valuations", () => {
  assert.equal(readKrakenTickerPrice({ XXBTZEUR: { c: ["50000", "1"] } }), 50000);
  for (const raw of [null, [], {}, { pair: {} }, { pair: { c: [] } }, { a: { c: [1] }, b: { c: [2] } }]) {
    assert.throws(() => readKrakenTickerPrice(raw), /invalid market price/);
  }
  for (const price of ["", "invalid", "Infinity", Infinity, NaN, null, 0, "-1"]) {
    assert.throws(() => readKrakenTickerPrice({ pair: { c: [price] } }), /invalid market price/);
  }
  for (const value of [Infinity, NaN, null, "1"]) assert.throws(() => requireFiniteKrakenValuation(value));
  assert.equal(requireFiniteKrakenValuation(-20), -20);
  assert.equal(requireFiniteKrakenValuation(0), 0);
});

test("used trade amounts and dates must be present before any sync writes", () => {
  const trade = { pair: "XXBTZEUR", type: "buy", time: 1700000000, vol: "0.01", price: "40000", cost: "400", fee: "2" };
  assert.doesNotThrow(() => validateKrakenTrade(trade));
  assert.doesNotThrow(() => validateKrakenTrade({ ...trade, fee: "-0.1" }));
  for (const patch of [
    { type: "unknown" }, { pair: "" }, { time: 0 }, { time: 1e300 }, { time: "missing" },
    { vol: "" }, { vol: "0" }, { price: null }, { price: -1 }, { cost: "" }, { cost: -1 }, { fee: null },
  ]) assert.throws(() => validateKrakenTrade({ ...trade, ...patch }), /invalid trade/);
});

test("a late snapshot error rolls back account, holdings, ledger and audit state together", t => {
  const db = new DatabaseSync(":memory:"); t.after(() => db.close());
  db.exec(`
    CREATE TABLE accounts(id TEXT PRIMARY KEY, value REAL, audit TEXT);
    CREATE TABLE holdings(account_id TEXT, quantity REAL);
    CREATE TABLE ledger(id TEXT PRIMARY KEY, amount REAL);
    CREATE TABLE snapshots(account_id TEXT, value REAL);
    INSERT INTO accounts VALUES ('a',100,'old');
    INSERT INTO holdings VALUES ('a',1);
    INSERT INTO ledger VALUES ('old',100);
    INSERT INTO snapshots VALUES ('a',100);
    CREATE TRIGGER reject_snapshot BEFORE INSERT ON snapshots
      BEGIN SELECT RAISE(ABORT,'Injected snapshot failure'); END;
  `);
  const dump = () => Object.fromEntries(["accounts", "holdings", "ledger", "snapshots"]
    .map(table => [table, db.prepare("SELECT * FROM " + table).all()]));
  const before = dump();
  const write = () => {
    db.exec("UPDATE accounts SET value=200,audit='new'; DELETE FROM holdings; INSERT INTO holdings VALUES ('a',2); INSERT INTO ledger VALUES ('new',200); INSERT INTO snapshots VALUES ('a',200)");
    return "committed";
  };
  assert.throws(() => commitKrakenSync(db, write), /Injected snapshot failure/);
  assert.deepEqual(dump(), before);
  db.exec("DROP TRIGGER reject_snapshot; BEGIN");
  assert.equal(commitKrakenSync(db, write), "committed");
  assert.equal(db.prepare("SELECT value FROM accounts").get().value, 200);
  db.exec("ROLLBACK");
  assert.deepEqual(dump(), before);
});

test("the sync write callback must be synchronous", t => {
  const db = new DatabaseSync(":memory:"); t.after(() => db.close());
  db.exec("CREATE TABLE state(value); INSERT INTO state VALUES ('before')");
  assert.throws(() => commitKrakenSync(db, () => {
    db.exec("UPDATE state SET value='during'");
    return Promise.resolve();
  }), /must be synchronous/);
  assert.equal(db.prepare("SELECT value FROM state").get().value, "before");
});
