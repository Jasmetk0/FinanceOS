import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  importCashFlowRows,
  CashFlowLegacySourceRequiredError,
} from "../lib/server/cashflow-import-core.ts";

const original = {
  externalId: "1",
  occurredAt: "2026-03-01T12:00:00.000Z",
  amount: -100,
  currency: "CZK",
  description: "Groceries",
  category: "food",
  sourceLabel: "Same merchant",
};

function legacyId(row, ordinal = 0) {
  if (row.externalId?.trim()) return "cashflow-import:external:" + row.externalId.trim();
  const hash = crypto.createHash("sha256").update(JSON.stringify({
    occurredAt: new Date(row.occurredAt).toISOString(),
    amount: row.amount,
    currency: row.currency.toUpperCase(),
    description: row.description || "",
    category: row.category || "",
    sourceLabel: row.sourceLabel || "",
  })).digest("hex").slice(0, 32);
  return "cashflow-import:hash:" + hash + ":" + ordinal;
}

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts(id TEXT PRIMARY KEY);
    CREATE TABLE transactions(
      id TEXT PRIMARY KEY, provider TEXT NOT NULL,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      external_id TEXT NOT NULL, kind TEXT NOT NULL, occurred_at TEXT NOT NULL,
      currency TEXT NOT NULL, amount REAL NOT NULL, amount_czk REAL,
      asset_id TEXT, quantity REAL, price REAL, fee REAL,
      note TEXT, category TEXT, source_label TEXT,
      flow_scope TEXT NOT NULL DEFAULT 'legacy', counterparty_ref TEXT,
      transfer_value_czk REAL, raw_json TEXT, UNIQUE(provider, external_id)
    );
  `);
  const ensureAccount = () => {
    db.prepare("INSERT OR IGNORE INTO accounts VALUES ('manual-main')").run();
    return "manual-main";
  };
  const writer = db.prepare(`
    INSERT INTO transactions(
      id, provider, account_id, external_id, kind, occurred_at,
      currency, amount, amount_czk, note, category, source_label, raw_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider, external_id) DO UPDATE SET
      account_id = excluded.account_id, kind = excluded.kind,
      occurred_at = excluded.occurred_at, currency = excluded.currency,
      amount = excluded.amount, amount_czk = excluded.amount_czk,
      note = excluded.note, category = excluded.category,
      source_label = excluded.source_label, raw_json = excluded.raw_json
  `);
  const writeTransaction = (input) => {
    writer.run(
      "tx_" + crypto.createHash("sha256").update(input.provider + ":" + input.externalId).digest("hex").slice(0, 24),
      input.provider, input.accountId, input.externalId, input.kind,
      input.occurredAt, input.currency, input.amount, input.amountCzk,
      input.note ?? null, input.category ?? null, input.sourceLabel ?? null,
      JSON.stringify(input.raw),
    );
  };
  const all = () => db.prepare("SELECT * FROM transactions ORDER BY id").all().map(row => ({ ...row }));
  const accounts = () => db.prepare("SELECT id FROM accounts ORDER BY id").all().map(row => ({ ...row }));
  const deps = { db, ensureAccount, writeTransaction, toCzk: async (amount) => amount };
  const run = (input, overrides = {}) => importCashFlowRows(
    { importSource: "Bank A / current", rows: [original], ...input }, { ...deps, ...overrides },
  );
  const seedLegacy = (row = original, overrides = {}, ordinal = 0) => {
    writeTransaction({
      provider: "manual", accountId: ensureAccount(), externalId: legacyId(row, ordinal),
      kind: row.kind || (row.amount > 0 ? "income" : "expense"),
      occurredAt: new Date(row.occurredAt).toISOString(),
      currency: row.currency.toUpperCase(), amount: row.amount, amountCzk: row.amount,
      note: row.description?.trim() || null, category: row.category?.trim() || null,
      sourceLabel: row.sourceLabel?.trim() || "CSV import",
      raw: { imported: true, importType: "cashflow" }, ...overrides,
    });
  };
  return { db, run, seedLegacy, all, accounts, ensureAccount, writeTransaction };
}

test("bank/account namespace prevents external ID collisions even for one merchant", async (t) => {
  const { run, all } = fixture(t);
  await run({ importSource: "Bank A / current" });
  await run({ importSource: "Bank B / current", rows: [{ ...original, amount: -240 }] });
  assert.equal(all().length, 2);
  assert.deepEqual(all().map(row => row.amount).sort((a, b) => a - b), [-240, -100]);
  assert.equal(new Set(all().map(row => row.external_id)).size, 2);
  assert.deepEqual(new Set(all().map(row => JSON.parse(row.raw_json).importSource)),
    new Set(["bank a / current", "bank b / current"]));

  await run({ importSource: "  BANK A /   current  ", filename: "renamed-export.csv" });
  assert.equal(all().length, 2);
  assert.equal(all().find(row => JSON.parse(row.raw_json).importSource === "bank b / current").amount, -240);
  await run({ importSource: "Bank A / current", rows: [{ ...original, amount: -125 }] });
  assert.deepEqual(all().map(row => row.amount).sort((a, b) => a - b), [-240, -125]);
});

test("identical rows from distinct new sources remain separate", async (t) => {
  const { run, all } = fixture(t);
  await run({ importSource: "Account A" });
  await run({ importSource: "Account B" });
  assert.equal(all().length, 2);
  assert.equal(all().reduce((sum, row) => sum + row.amount, 0), -200);
});

test("ID-less row multiplicity stays idempotent and source-scoped", async (t) => {
  const { run, all } = fixture(t);
  const row = { ...original, externalId: undefined };
  const input = { rows: [row, row] };
  await run(input);
  await run(input);
  assert.equal(all().length, 2);
  await run({ ...input, importSource: "Bank B / current" });
  assert.equal(all().length, 4);
  assert.equal(new Set(all().map(row => row.external_id)).size, 4);
});

test("matching legacy rows require explicit account attribution before any writes", async (t) => {
  const { run, seedLegacy, all, accounts } = fixture(t);
  seedLegacy();
  const before = all();
  const beforeAccounts = accounts();
  await assert.rejects(run({ rows: [{ ...original, externalId: "new" }, original] }), error => {
    assert.ok(error instanceof CashFlowLegacySourceRequiredError);
    assert.equal(error.code, "CASHFLOW_LEGACY_SOURCE_REQUIRED");
    assert.equal(error.legacyMatches, 1);
    return true;
  });
  assert.deepEqual(all(), before);
  assert.deepEqual(accounts(), beforeAccounts);
});

test("explicit adoption preserves the old row and FX value, then retries without duplicates", async (t) => {
  const { run, seedLegacy, all } = fixture(t);
  seedLegacy(original, { amountCzk: -101.5 });
  const before = all()[0];
  const result = await run({ legacyMatchAction: "adopt" });
  assert.equal(result.legacyAdopted, 1);
  assert.equal(result.legacyConflicts, 0);
  assert.equal(all().length, 1);
  const after = all()[0];
  assert.equal(after.id, before.id);
  assert.notEqual(after.external_id, before.external_id);
  const metadata = JSON.parse(after.raw_json);
  assert.equal(metadata.legacyExternalId, before.external_id);
  assert.equal(metadata.importSource, "bank a / current");
  assert.deepEqual(
    { ...after, external_id: before.external_id, raw_json: before.raw_json },
    before,
  );
  const repeat = await run({});
  assert.equal(repeat.legacyAdopted, 0);
  assert.equal(all().length, 1);
  assert.equal(all()[0].id, before.id);
});

test("ID-less legacy duplicates can be adopted without losing multiplicity", async (t) => {
  const { run, seedLegacy, all } = fixture(t);
  const row = { ...original, externalId: undefined };
  seedLegacy(row, {}, 0);
  seedLegacy(row, {}, 1);
  const ids = all().map(row => row.id);
  const result = await run({ rows: [row, row], legacyMatchAction: "adopt" });
  assert.equal(result.legacyAdopted, 2);
  assert.deepEqual(all().map(row => row.id), ids);
  await run({ rows: [row, row] });
  assert.equal(all().length, 2);
});

test("explicit different-account selection retains legacy and creates one scoped row", async (t) => {
  const { run, seedLegacy, all } = fixture(t);
  seedLegacy();
  const legacy = all()[0];
  const result = await run({ legacyMatchAction: "keep" });
  assert.equal(result.legacyConflicts, 1);
  assert.equal(result.legacyAdopted, 0);
  assert.equal(all().length, 2);
  assert.deepEqual(all().find(row => row.id === legacy.id), legacy);
  await run({});
  assert.equal(all().length, 2);
  assert.deepEqual(all().find(row => row.id === legacy.id), legacy);
});

test("colliding legacy bank IDs with different payloads are never overwritten or adopted", async (t) => {
  const { run, seedLegacy, all } = fixture(t);
  seedLegacy({ ...original, amount: -700, sourceLabel: "Older bank" });
  const legacy = all()[0];
  const result = await run({ legacyMatchAction: "adopt" });
  assert.equal(result.legacyAdopted, 0);
  assert.equal(result.legacyConflicts, 1);
  assert.equal(all().length, 2);
  assert.deepEqual(all().find(row => row.id === legacy.id), legacy);
});

test("legacy metadata and user classification must match before adoption", async (t) => {
  const { run, seedLegacy, all, db } = fixture(t);
  seedLegacy(original, { raw: { userEdited: true } });
  const before = all()[0];
  await run({ legacyMatchAction: "adopt" });
  assert.equal(all().length, 2);
  assert.deepEqual(all().find(row => row.id === before.id), before);
  db.exec("DELETE FROM transactions");
  seedLegacy();
  db.exec("UPDATE transactions SET flow_scope = 'internal'");
  const classified = all()[0];
  const result = await run({ legacyMatchAction: "adopt" });
  assert.equal(result.legacyAdopted, 0);
  assert.deepEqual(all().find(row => row.id === classified.id), classified);
});

test("different duplicate IDs abort before FX or account creation; identical duplicates count once", async (t) => {
  const { run, all, accounts } = fixture(t);
  let conversions = 0;
  await assert.rejects(
    run({ rows: [original, { ...original, amount: -120 }] }, {
      toCzk: async () => { conversions += 1; return 0; },
    }),
    /různé pohyby se stejným externím ID/,
  );
  assert.equal(conversions, 0);
  assert.deepEqual(all(), []);
  assert.deepEqual(accounts(), []);
  const result = await run({ rows: [original, original] });
  assert.equal(result.imported, 1);
  assert.equal(result.skipped, 1);
  assert.equal(all().length, 1);
});

test("FX failures and invalid conversions leave the entire import untouched", async (t) => {
  const { run, all, accounts } = fixture(t);
  let conversions = 0;
  await assert.rejects(run({ rows: [original, { ...original, externalId: "2" }] }, {
    toCzk: async (amount) => {
      if (++conversions === 2) throw new Error("FX unavailable");
      return amount;
    },
  }), /FX unavailable/);
  assert.deepEqual(all(), []);
  assert.deepEqual(accounts(), []);
  await assert.rejects(run({}, { toCzk: async () => Number.NaN }), /neplatnou částku/);
  assert.deepEqual(accounts(), []);
  await run({}, { toCzk: async () => null });
  assert.equal(all()[0].amount_czk, null);
});

test("late SQLite failure rolls back adopted identities and leaves an outer transaction intact", async (t) => {
  const { run, seedLegacy, all, accounts, db } = fixture(t);
  seedLegacy();
  db.exec(`
    CREATE TRIGGER reject_bad BEFORE INSERT ON transactions
    WHEN NEW.external_id LIKE '%:external:bad'
    BEGIN SELECT RAISE(ABORT, 'injected cashflow failure'); END;
    BEGIN;
    INSERT INTO accounts VALUES ('outer');
  `);
  const before = all();
  const beforeAccounts = accounts();
  await assert.rejects(run({
    rows: [original, { ...original, externalId: "bad" }],
    legacyMatchAction: "adopt",
  }), /injected cashflow failure/);
  assert.deepEqual(all(), before);
  assert.deepEqual(accounts(), beforeAccounts);
  assert.equal(db.isTransaction, true);
  db.exec("ROLLBACK");
  assert.equal(accounts().some(row => row.id === "outer"), false);
});

test("late write failure also removes a newly created manual account", async (t) => {
  const { run, all, accounts, writeTransaction } = fixture(t);
  let writes = 0;
  await assert.rejects(run({ rows: [original, { ...original, externalId: "2" }] }, {
    writeTransaction(input) {
      writeTransaction(input);
      if (++writes === 2) throw new Error("write failed");
    },
  }), /write failed/);
  assert.deepEqual(all(), []);
  assert.deepEqual(accounts(), []);
});

test("a conflicting scoped identity with another source marker is left untouched", async (t) => {
  const { run, all, db } = fixture(t);
  await run({});
  db.prepare("UPDATE transactions SET raw_json = ?").run(JSON.stringify({
    imported: true, importType: "cashflow", importVersion: 2, importSource: "another source",
  }));
  const before = all();
  await assert.rejects(run({ rows: [{ ...original, amount: -500 }] }), /nejednoznačný zdroj/);
  assert.deepEqual(all(), before);
});

test("missing namespace is rejected and an all-invalid batch creates no account", async (t) => {
  const { run, all, accounts } = fixture(t);
  for (const importSource of [undefined, "", "   ", "a".repeat(201)]) {
    await assert.rejects(run({ importSource }), /zdroje importu/);
  }
  await assert.rejects(run({ legacyMatchAction: "guess" }), /Neplatná volba/);
  const result = await run({ rows: [null, { ...original, amount: 0 }, { ...original, occurredAt: "invalid" }] });
  assert.equal(result.imported, 0);
  assert.equal(result.skipped, 3);
  assert.deepEqual(all(), []);
  assert.deepEqual(accounts(), []);
});

test("legacy rows remain recognizable after the real manual flow-scope startup backfill", async (t) => {
  const { run, seedLegacy, all, db } = fixture(t);
  seedLegacy();
  const source = readFileSync(new URL("../lib/server/db.ts", import.meta.url), "utf8");
  const manualBackfill = source.match(
    /UPDATE transactions\s+SET flow_scope = 'not_applicable'\s+WHERE provider = 'manual'\s+AND flow_scope = 'legacy';/,
  )?.[0];
  assert.ok(manualBackfill, "exercise the actual manual startup repair SQL");
  db.exec(manualBackfill);
  const legacy = all()[0];
  assert.equal(legacy.flow_scope, "not_applicable");
  await assert.rejects(run({}), CashFlowLegacySourceRequiredError);
  assert.deepEqual(all(), [legacy]);
  const result = await run({ legacyMatchAction: "adopt" });
  assert.equal(result.legacyAdopted, 1);
  assert.equal(all().length, 1);
  assert.equal(all()[0].flow_scope, "not_applicable");
  assert.deepEqual(
    { ...all()[0], external_id: legacy.external_id, raw_json: legacy.raw_json },
    legacy,
  );
  await run({});
  assert.equal(all().length, 1);
  assert.equal(all()[0].id, legacy.id);
});
