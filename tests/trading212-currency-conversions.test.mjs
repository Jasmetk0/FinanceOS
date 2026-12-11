import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {repairTrading212CurrencyConversions} from "../lib/server/trading212-currency-conversions.ts";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE transactions (
    id TEXT PRIMARY KEY, provider TEXT, account_id TEXT, occurred_at TEXT,
    kind TEXT, currency TEXT, amount_czk REAL, raw_json TEXT,
    flow_scope TEXT, category TEXT, counterparty_ref TEXT, external_id TEXT, amount REAL
  )`);
  const insert = db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?,?)");
  const add = (id, kind, currency, amount, extra = {}) => insert.run(
    id, extra.provider ?? "trading212", extra.account ?? "a",
    extra.at ?? "2026-12-01T10:00:00Z", kind, currency, amount,
    extra.raw ?? null, kind === "deposit" ? "unclassified" : "external",
    kind === "deposit" ? "cash_in_unclassified" : "cash_out_external",
    extra.external ?? "cash:" + id, extra.amount ?? amount,
  );
  const read = () => db.prepare("SELECT * FROM transactions ORDER BY id").all().map(row => ({...row}));
  return {db, add, read};
}

test("unique FX evidence changes only its two rows and preserves concurrent cash flows", t => {
  const {db, add, read} = fixture(t);
  add("deposit-fx", "deposit", "CZK", 1000);
  add("withdrawal-fx", "withdrawal", "EUR", -1000);
  add("external-deposit", "deposit", "CZK", 500);
  add("external-withdrawal", "withdrawal", "CZK", -700);
  add("other-account", "withdrawal", "EUR", -1000, {account: "b"});
  add("other-provider", "deposit", "CZK", 1000, {provider: "manual"});
  add("other-time", "deposit", "CZK", 1000, {at: "2026-12-01T10:00:01Z"});
  add("rich-export", "deposit", "USD", 1000, {raw: '{"financeOsCardExport":{}}'});
  const before = read();
  repairTrading212CurrencyConversions(db);
  const after = read();
  for (const row of after) {
    const original = before.find(value => value.id === row.id);
    if (["deposit-fx", "withdrawal-fx"].includes(row.id)) {
      assert.deepEqual(row, {...original, kind: "transfer", flow_scope: "internal",
        category: "currency_conversion", counterparty_ref: "fx:2026-12-01T10:00:00Z"});
    } else assert.deepEqual(row, original);
  }
  repairTrading212CurrencyConversions(db);
  assert.deepEqual(read(), after, "repair is idempotent");
});

test("ambiguous pairs and invalid values remain unchanged, independent unique pair can resolve", t => {
  const {db, add, read} = fixture(t);
  add("a", "deposit", "CZK", 1000);
  add("b", "deposit", "USD", 1000);
  add("c", "withdrawal", "EUR", -1000);
  add("d", "deposit", "CZK", 3000);
  add("e", "withdrawal", "EUR", -3000);
  add("zero-in", "deposit", "CZK", 0);
  add("zero-out", "withdrawal", "EUR", 0);
  add("invalid-in", "deposit", "CZK", Infinity);
  add("invalid-out", "withdrawal", "EUR", -Infinity);
  add("missing", "deposit", "USD", null);
  const before = read();
  repairTrading212CurrencyConversions(db);
  for (const row of read()) {
    if (["d", "e"].includes(row.id)) assert.equal(row.kind, "transfer");
    else assert.deepEqual(row, before.find(value => value.id === row.id));
  }
});

test("same-currency or out-of-tolerance movements are never inferred as FX", t => {
  const {db, add, read} = fixture(t);
  add("same-in", "deposit", "CZK", 1000);
  add("same-out", "withdrawal", "czk", -1000);
  add("different-out", "withdrawal", "EUR", -1500);
  const before = read();
  repairTrading212CurrencyConversions(db);
  assert.deepEqual(read(), before);
});

test("a failed repair rolls back all pairs and composes inside an outer transaction", t => {
  const {db, add, read} = fixture(t);
  add("first-in", "deposit", "CZK", 1000);
  add("first-out", "withdrawal", "EUR", -1000);
  add("second-in", "deposit", "CZK", 3000);
  add("second-out", "withdrawal", "EUR", -3000);
  const before = read();
  db.exec(`CREATE TRIGGER reject_conversion BEFORE UPDATE ON transactions
    WHEN NEW.id = 'second-out' AND NEW.kind = 'transfer'
    BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
  assert.throws(() => repairTrading212CurrencyConversions(db), /fixture failure/);
  assert.deepEqual(read(), before);
  db.exec("DROP TRIGGER reject_conversion; BEGIN");
  repairTrading212CurrencyConversions(db);
  assert.equal(read().filter(row => row.kind === "transfer").length, 4);
  db.exec("ROLLBACK");
  assert.deepEqual(read(), before);
});

test("legacy unsigned withdrawal magnitudes retain conversion compatibility", t => {
  const {db, add, read} = fixture(t);
  add("in", "deposit", "CZK", 1000);
  add("out", "withdrawal", "EUR", 1000);
  repairTrading212CurrencyConversions(db);
  assert.equal(read().filter(row => row.kind === "transfer").length, 2);
});

test("old timestamp-wide FX corruption is recovered only from matching original coarse evidence", t => {
  const {db, add, read} = fixture(t);
  const time = "2026-12-01T10:00:00Z";
  const raw = (id, type, currency, amount, extra = {}) => JSON.stringify({
    id, type, currency, amount, dateTime: time, ...extra,
  });
  add("in", "deposit", "CZK", 1000, {raw: raw("in", "DEPOSIT", "CZK", 1000)});
  add("out", "withdrawal", "EUR", -1000, {amount: -40, raw: raw("out", "WITHDRAW", "EUR", -40)});
  add("ordinary", "deposit", "CZK", 500, {raw: raw("ordinary", "DEPOSIT", "CZK", 500)});
  add("invalid-json", "deposit", "CZK", 110, {raw: "invalid"});
  add("unknown-kind", "deposit", "CZK", 120, {raw: raw("unknown-kind", "TRANSFER", "CZK", 120)});
  add("wrong-id", "deposit", "CZK", 130, {raw: raw("different-id", "DEPOSIT", "CZK", 130)});
  add("wrong-date", "deposit", "CZK", 140, {raw: raw("wrong-date", "DEPOSIT", "CZK", 140, {dateTime: "2026-12-02T10:00:00Z"})});
  add("edited-amount", "deposit", "CZK", 150, {raw: raw("edited-amount", "DEPOSIT", "CZK", 151)});
  add("rich", "deposit", "CZK", 160, {raw: raw("rich", "DEPOSIT", "CZK", 160, {financeOsCardExport: {csvId: "rich"}})});
  add("other-provider", "deposit", "CZK", 170, {provider: "manual", raw: raw("other-provider", "DEPOSIT", "CZK", 170)});
  add("other-reference", "deposit", "CZK", 180, {raw: raw("other-reference", "DEPOSIT", "CZK", 180)});
  add("wrong-currency", "deposit", "CZK", 190, {raw: raw("wrong-currency", "DEPOSIT", "EUR", 190)});
  add("other-source", "deposit", "CZK", 200, {external: "manual-entry", raw: raw("other-source", "DEPOSIT", "CZK", 200)});
  db.exec(`UPDATE transactions SET kind='transfer',flow_scope='internal',
    category='currency_conversion',counterparty_ref='fx:'||occurred_at;
    UPDATE transactions SET counterparty_ref='manual-reference' WHERE id='other-reference'`);
  const before = read();
  repairTrading212CurrencyConversions(db);
  const after = read();
  for (const row of after) {
    const original = before.find(value => value.id === row.id);
    assert.deepEqual(row, row.id === "ordinary" ? {
      ...original, kind: "deposit", flow_scope: "unclassified",
      category: "cash_in_unclassified", counterparty_ref: null,
    } : original, row.id);
  }
  repairTrading212CurrencyConversions(db);
  assert.deepEqual(read(), after, "recovery and re-inference are idempotent");
});

test("recovery of previously inferred rows rolls back together with a failed reclassification", t => {
  const {db, add, read} = fixture(t);
  const time = "2026-12-01T10:00:00Z";
  for (const [id, kind, currency, amount, type] of [
    ["in", "deposit", "CZK", 1000, "DEPOSIT"],
    ["out", "withdrawal", "EUR", -1000, "WITHDRAWAL"],
    ["extra", "deposit", "CZK", 500, "DEPOSIT"],
  ]) add(id, kind, currency, amount, {raw: JSON.stringify({id, type, currency, amount, dateTime: time})});
  db.exec(`UPDATE transactions SET kind='transfer',flow_scope='internal',
    category='currency_conversion',counterparty_ref='fx:'||occurred_at;
    CREATE TRIGGER reject_reclassification BEFORE UPDATE ON transactions
      WHEN OLD.kind='withdrawal' AND NEW.kind='transfer'
      BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
  const before = read();
  assert.throws(() => repairTrading212CurrencyConversions(db), /fixture failure/);
  assert.deepEqual(read(), before);
});
