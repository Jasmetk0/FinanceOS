import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { replaceHoldingRows } from "../lib/server/holdings-store.mjs";

const row = (id, account = "a", asset = id, quantity = 1) =>
  [id, account, asset, quantity, null, 10, "CZK", 10, 10, null, null, "2026-01-01", null];

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE holdings (
      id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, asset_id TEXT NOT NULL,
      quantity REAL NOT NULL, average_price REAL, current_price REAL,
      currency TEXT NOT NULL, market_value REAL NOT NULL, market_value_czk REAL NOT NULL,
      unrealized_pnl REAL, unrealized_pnl_czk REAL, updated_at TEXT NOT NULL, raw_json TEXT
    );
  `);
  replaceHoldingRows(db, "a", [row("old")]);
  replaceHoldingRows(db, "b", [row("other", "b")]);
  return db;
}

const ids = (db) => db.prepare("SELECT id FROM holdings ORDER BY id").all().map(r => r.id);

test("successful holding replacement affects only the specified account", (t) => {
  const db = fixture(t);
  replaceHoldingRows(db, "a", [row("new1"), row("new2")]);
  assert.deepEqual(ids(db), ["new1", "new2", "other"]);
  replaceHoldingRows(db, "a", []);
  assert.deepEqual(ids(db), ["other"]);
});

test("a failing insert after a successful insert restores the entire old snapshot", (t) => {
  const db = fixture(t);
  assert.throws(() => replaceHoldingRows(db, "a", [row("new"), row("new")]), /UNIQUE|constraint/i);
  assert.deepEqual(ids(db), ["old", "other"]);
  replaceHoldingRows(db, "a", [row("retry")]);
  assert.deepEqual(ids(db), ["other", "retry"]);
});

test("a mismatched account is rejected without changing either account", (t) => {
  const db = fixture(t);
  assert.throws(() => replaceHoldingRows(db, "a", [row("new"), row("wrong", "b")]), /another account/);
  assert.deepEqual(ids(db), ["old", "other"]);
});

test("holding savepoint does not commit an enclosing import transaction", (t) => {
  const db = fixture(t);
  db.exec("BEGIN IMMEDIATE;");
  replaceHoldingRows(db, "a", [row("new")]);
  assert.deepEqual(ids(db), ["new", "other"]);
  db.exec("ROLLBACK;");
  assert.deepEqual(ids(db), ["old", "other"]);
});

test("a failed holding savepoint preserves other writes in the enclosing transaction", (t) => {
  const db = fixture(t);
  db.exec("BEGIN IMMEDIATE;");
  replaceHoldingRows(db, "b", [row("changed", "b")]);
  assert.throws(() => replaceHoldingRows(db, "a", [row("new"), row("new")]), /UNIQUE|constraint/i);
  assert.deepEqual(ids(db), ["changed", "old"]);
  db.exec("COMMIT;");
  assert.deepEqual(ids(db), ["changed", "old"]);
});
