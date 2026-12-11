import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { normalizeKrakenAssetCode } from "../lib/shared/kraken-pair-resolution.ts";
import { canonicalCryptoIdentity, quantitiesApproximatelyEqual } from "../lib/shared/finance-normalization.mjs";
import { candidateOutgoingBookValue, matchesWalletAddress } from "../lib/shared/wallet-transfer-evidence.ts";

// Execute the production FIFO, mirror and repository SQL without initializing
// the application's database singleton or calling either provider's network API.
function compileProduction(path, functions, dependencies, constants = []) {
  const text = readFileSync(new URL(path, import.meta.url), "utf8");
  const ast = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const wanted = new Set(functions);
  const declarations = ast.statements.filter(node =>
    ts.isFunctionDeclaration(node) && wanted.has(node.name?.text));
  assert.equal(declarations.length, wanted.size, "All production functions must be selected: " + path);
  const constantDeclarations = ast.statements.filter(node =>
    ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(item => constants.includes(item.name.getText(ast))));
  assert.equal(constantDeclarations.length, constants.length, "All production constants must be selected");
  const selected = [...constantDeclarations, ...declarations]
    .map(node => node.getText(ast).replace(/^export\s+/, "")).join("\n");
  const { outputText } = ts.transpileModule(selected, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return new Function(...dependencies, outputText + "\nreturn {" + functions.join(",") + "};");
}

const loadRepository = compileProduction("../lib/server/repository.ts", [
  "stableId", "assetId", "transactionId", "upsertAsset", "upsertTransaction",
], ["getDb", "crypto"]);
const loadKraken = compileProduction("../lib/server/integrations/kraken.ts", [
  "asObject", "numberValue", "normalizeAssetCode", "isFiat", "consumeLots",
  "repairLegacyKrakenLedgerQuantities", "rebuildKrakenTransferBookValuesAndCostBasis",
], ["getDb", "normalizeKrakenAssetCode", "quantitiesApproximatelyEqual"]);
const loadPhantom = compileProduction("../lib/server/integrations/phantom.ts", [
  "asObject", "num", "text", "destinationFromRaw", "matchesAddress",
  "phantomAssetExternalId", "linkKrakenTransfers",
], ["getDb", "upsertAsset", "upsertTransaction", "canonicalCryptoIdentity",
  "matchesWalletAddress", "candidateOutgoingBookValue"], ["USDC_MINT"]);

const address = "A".repeat(44);
function closeTo(actual, expected, message = "") {
  assert.equal(typeof actual, "number", message);
  assert.ok(Math.abs(actual - expected) < 1e-9, message + ": " + actual + " != " + expected);
}

function fixture(t, {
  lots = [{ quantity: 2, cost: 200 }],
  withdrawals = [{ amount: 1, fee: 0.1 }],
  remaining = Math.max(0, lots.reduce((sum, lot) => sum + lot.quantity, 0) -
    withdrawals.reduce((sum, row) => sum + row.amount + row.fee, 0)),
} = {}) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec([
    "PRAGMA foreign_keys=ON;",
    "CREATE TABLE accounts (id TEXT PRIMARY KEY, provider TEXT, raw_json TEXT,",
    "realized_pnl_czk REAL, realized_pnl_status TEXT, unrealized_pnl_czk REAL, unrealized_pnl_status TEXT);",
    "CREATE TABLE assets (id TEXT PRIMARY KEY, provider TEXT, external_id TEXT, symbol TEXT, name TEXT,",
    "asset_class TEXT, currency TEXT, canonical_key TEXT, isin TEXT, listing_symbol TEXT, raw_json TEXT,",
    "UNIQUE(provider, external_id));",
    "CREATE TABLE transactions (id TEXT PRIMARY KEY, provider TEXT, account_id TEXT REFERENCES accounts(id),",
    "external_id TEXT, kind TEXT, occurred_at TEXT, currency TEXT, amount REAL, amount_czk REAL,",
    "asset_id TEXT REFERENCES assets(id), quantity REAL, price REAL, fee REAL, note TEXT,",
    "category TEXT, source_label TEXT, flow_scope TEXT, counterparty_ref TEXT, transfer_value_czk REAL,",
    "raw_json TEXT, UNIQUE(provider, external_id));",
    "CREATE TABLE holdings (id TEXT PRIMARY KEY, account_id TEXT REFERENCES accounts(id),",
    "asset_id TEXT REFERENCES assets(id), quantity REAL, market_value_czk REAL,",
    "average_price REAL, unrealized_pnl_czk REAL, raw_json TEXT);",
    "INSERT INTO accounts VALUES ('kraken-account','kraken','{\"auditMarker\":\"keep\"}',0,'unavailable',0,'unavailable');",
    "INSERT INTO accounts VALUES ('phantom-account','phantom','{}',0,'unavailable',0,'unavailable');",
  ].join("\n"));
  const repository = loadRepository(() => db, crypto);
  const kraken = loadKraken(() => db, normalizeKrakenAssetCode, quantitiesApproximatelyEqual);
  const phantom = loadPhantom(() => db, repository.upsertAsset, repository.upsertTransaction,
    canonicalCryptoIdentity, matchesWalletAddress, candidateOutgoingBookValue);
  const asset = repository.upsertAsset({
    provider: "kraken", externalId: "SOL", symbol: "SOL", name: "Solana",
    assetClass: "crypto", currency: "USD", canonicalKey: "crypto:SOL",
  });
  const buyIds = lots.map((lot, index) => {
    const externalId = "trade:buy-" + index;
    repository.upsertTransaction({
      provider: "kraken", accountId: "kraken-account", externalId, kind: "buy",
      occurredAt: "2026-01-01T00:00:" + String(index).padStart(2, "0") + ".000Z",
      currency: "CZK", amount: -(lot.cost ?? 200), amountCzk: lot.cost === null ? null : -lot.cost,
      assetId: asset, quantity: lot.quantity, fee: 0, category: "trade", flowScope: "not_applicable",
      raw: { type: "buy", fixtureLot: index },
    });
    return repository.transactionId("kraken", externalId);
  });
  const withdrawalIds = withdrawals.map((row, index) => {
    const externalId = "ledger:withdraw-" + index;
    repository.upsertTransaction({
      provider: "kraken", accountId: "kraken-account", externalId, kind: "transfer",
      occurredAt: "2026-02-01T00:00:" + String(index).padStart(2, "0") + ".000Z",
      currency: "SOL", amount: -row.amount, amountCzk: null, assetId: asset,
      // The real legacy repair below derives the full balance delta from raw data.
      quantity: -row.amount, fee: row.fee, note: "Provider audit record",
      category: "wallet_transfer_out_unclassified", flowScope: "unclassified",
      raw: {
        type: "withdrawal", amount: String(-row.amount), fee: String(row.fee),
        financeOsFundingTxid: "4".repeat(88),
        financeOsWithdrawalStatus: { info: address },
      },
    });
    return repository.transactionId("kraken", externalId);
  });
  db.prepare("INSERT INTO holdings VALUES ('kraken-sol','kraken-account',?,?,135,NULL,NULL,'{}')")
    .run(asset, remaining);
  kraken.repairLegacyKrakenLedgerQuantities();
  return {
    db, repository, kraken, phantom, asset, buyIds, withdrawalIds,
    source: (index = 0) => db.prepare("SELECT * FROM transactions WHERE id=?").get(withdrawalIds[index]),
    mirror: (index = 0) => db.prepare("SELECT * FROM transactions WHERE provider='phantom' AND external_id=?")
      .get("kraken-transfer:" + withdrawalIds[index]),
    holding: () => db.prepare("SELECT * FROM holdings WHERE id='kraken-sol'").get(),
    account: () => db.prepare("SELECT * FROM accounts WHERE id='kraken-account'").get(),
    rebuild() {
      kraken.rebuildKrakenTransferBookValuesAndCostBasis();
      return phantom.linkKrakenTransfers("phantom-account", address);
    },
    dump: () => JSON.stringify(["accounts", "assets", "transactions", "holdings"]
      .map(table => db.prepare("SELECT * FROM " + table + " ORDER BY id").all())),
  };
}

test("withdrawal transfers delivered basis only and conserves fee and remaining FIFO basis", t => {
  const f = fixture(t);
  const audit = f.source().raw_json;
  closeTo(f.source().quantity, -1.1);
  assert.deepEqual(f.rebuild(), { matched: 1, matchedWithBookValue: 1 });
  const source = f.source(), mirror = f.mirror(), holding = f.holding();
  closeTo(source.transfer_value_czk, -100);
  closeTo(mirror.transfer_value_czk, 100);
  closeTo(source.amount, -1);
  closeTo(source.quantity, -1.1);
  closeTo(source.fee, 0.1);
  closeTo(mirror.amount, 1);
  closeTo(mirror.quantity, 1);
  assert.equal(mirror.fee, 0);
  assert.equal(mirror.amount_czk, null);
  closeTo(holding.quantity, 0.9);
  closeTo(holding.average_price, 100);
  closeTo(holding.unrealized_pnl_czk, 45);
  closeTo(mirror.transfer_value_czk + holding.quantity * holding.average_price + 10, 200);
  assert.equal(source.raw_json, audit);
  assert.equal(source.note, "Provider audit record");
  assert.equal(source.flow_scope, "internal");
  assert.equal(source.counterparty_ref, "phantom:" + address);
  assert.equal(JSON.parse(mirror.raw_json).costBasisEvidence, "provisional-kraken-book-value");
  assert.equal(JSON.parse(holding.raw_json).costBasisStatus, "complete");
  assert.equal(JSON.parse(f.account().raw_json).auditMarker, "keep");
});

test("destination consumes the first FIFO lot before a fee consumes a differently priced lot", t => {
  const f = fixture(t, { lots: [{ quantity: 1, cost: 100 }, { quantity: 1, cost: 200 }] });
  f.rebuild();
  closeTo(f.source().transfer_value_czk, -100);
  closeTo(f.mirror().transfer_value_czk, 100);
  closeTo(f.holding().quantity, 0.9);
  closeTo(f.holding().average_price, 200);
  closeTo(f.holding().unrealized_pnl_czk, -45);
  // Destination 100 + fee 20 + remaining 180 = the original 300 CZK.
  closeTo(f.mirror().transfer_value_czk + 20 + f.holding().quantity * f.holding().average_price, 300);
});

test("multiple withdrawals, zero fee and repeated rebuilds conserve basis without duplicate mirrors", t => {
  const f = fixture(t, { withdrawals: [
    { amount: 1, fee: 0.1 }, { amount: 0.5, fee: 0.05 }, { amount: 0.1, fee: 0 },
  ] });
  assert.deepEqual(f.rebuild(), { matched: 3, matchedWithBookValue: 3 });
  [100, 50, 10].forEach((basis, index) => {
    closeTo(f.source(index).transfer_value_czk, -basis);
    closeTo(f.mirror(index).transfer_value_czk, basis);
  });
  closeTo(f.holding().quantity, 0.25);
  closeTo(f.holding().average_price, 100);
  closeTo(160 + 15 + f.holding().quantity * f.holding().average_price, 200);
  closeTo(f.db.prepare("SELECT SUM(transfer_value_czk) AS n FROM transactions WHERE kind='transfer'").get().n, 0);
  const previous = f.dump();
  f.kraken.repairLegacyKrakenLedgerQuantities();
  f.rebuild();
  assert.equal(f.dump(), previous);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE provider='phantom'").get().n, 3);
});

test("existing incorrect mirrors are corrected, cleared when basis becomes unknown, and restored idempotently", t => {
  const f = fixture(t);
  f.db.prepare("UPDATE transactions SET transfer_value_czk=-110 WHERE id=?").run(f.withdrawalIds[0]);
  f.phantom.linkKrakenTransfers("phantom-account", address);
  closeTo(f.mirror().transfer_value_czk, 110);
  f.rebuild();
  closeTo(f.mirror().transfer_value_czk, 100);
  f.db.prepare("UPDATE transactions SET amount_czk=NULL WHERE id=?").run(f.buyIds[0]);
  assert.deepEqual(f.rebuild(), { matched: 1, matchedWithBookValue: 0 });
  assert.equal(f.source().transfer_value_czk, null);
  assert.equal(f.mirror().transfer_value_czk, null);
  assert.equal(f.holding().average_price, null);
  assert.equal(JSON.parse(f.mirror().raw_json).costBasisEvidence, "unknown");
  assert.equal(f.account().realized_pnl_status, "partial");
  assert.equal(f.account().unrealized_pnl_status, "partial");
  f.db.prepare("UPDATE transactions SET amount_czk=-200 WHERE id=?").run(f.buyIds[0]);
  f.rebuild();
  closeTo(f.source().transfer_value_czk, -100);
  closeTo(f.mirror().transfer_value_czk, 100);
  assert.equal(f.account().unrealized_pnl_status, "available");
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE provider='phantom'").get().n, 1);
});

test("missing destination or fee lots and unresolved history never become a known transferred basis", async t => {
  for (const [name, options] of [
    ["missing destination basis", { lots: [{ quantity: 0.9, cost: 90 }] }],
    ["known destination but missing fee basis", { lots: [{ quantity: 1, cost: 100 }] }],
    ["unknown lot cost", { lots: [{ quantity: 2, cost: null }] }],
    ["unresolved trade pair", {}],
  ]) {
    await t.test(name, child => {
      const f = fixture(child, options);
      if (name === "unresolved trade pair") {
        f.repository.upsertTransaction({
          provider: "kraken", accountId: "kraken-account", externalId: "unresolved",
          kind: "adjustment", occurredAt: "2026-01-01T00:00:00.000Z",
          currency: "SOL", amount: 0, amountCzk: null, category: "kraken_trade_pair_review",
        });
      }
      f.rebuild();
      assert.equal(f.source().transfer_value_czk, null);
      assert.equal(f.mirror().transfer_value_czk, null);
      assert.equal(f.holding().average_price, null);
      assert.equal(f.holding().unrealized_pnl_czk, null);
      assert.equal(JSON.parse(f.account().raw_json).costBasisStatus, "partial");
      assert.equal(JSON.parse(f.mirror().raw_json).costBasisEvidence, "unknown");
    });
  }
});

test("invalid signed amount or fee split clears prior basis and marks remaining holdings incomplete", async t => {
  for (const [name, amount, fee] of [
    ["wrong direction", 1, 0.1], ["zero destination", 0, 0.1],
    ["missing destination", null, 0.1], ["missing fee", -1, null],
    ["negative fee", -1, -0.1], ["inconsistent fee", -1, 0.2],
    ["destination exceeds balance delta", -2, 0.1], ["non-finite fee", -1, Infinity],
  ]) {
    await t.test(name, child => {
      const f = fixture(child);
      f.db.prepare("UPDATE transactions SET amount=?, fee=?, transfer_value_czk=-110 WHERE id=?")
        .run(amount, fee, f.withdrawalIds[0]);
      f.rebuild();
      assert.equal(f.source().transfer_value_czk, null);
      assert.equal(f.mirror().transfer_value_czk, null);
      assert.equal(f.holding().average_price, null);
      assert.equal(JSON.parse(f.holding().raw_json).costBasisStatus, "incomplete");
      assert.equal(JSON.parse(f.account().raw_json).costBasisStatus, "partial");
      closeTo(f.source().quantity, -1.1);
    });
  }
});

test("previous inbound aggregate remains audit evidence and cannot establish outbound lot provenance", t => {
  const f = fixture(t, { lots: [], remaining: 0.9 });
  f.repository.upsertTransaction({
    provider: "kraken", accountId: "kraken-account", externalId: "inbound",
    kind: "transfer", occurredAt: "2026-01-01T00:00:00.000Z", currency: "SOL",
    amount: 2, amountCzk: null, assetId: f.asset, quantity: 2, fee: 0,
    category: "wallet_transfer_in_owned", flowScope: "internal",
    counterpartyRef: "phantom:" + address, transferValueCzk: 500,
  });
  assert.deepEqual(f.rebuild(), { matched: 2, matchedWithBookValue: 0 });
  assert.equal(f.source().transfer_value_czk, null);
  assert.equal(f.mirror().transfer_value_czk, null);
  assert.equal(f.holding().average_price, null);
  const inbound = f.db.prepare("SELECT id, transfer_value_czk FROM transactions WHERE external_id='inbound'").get();
  assert.equal(inbound.transfer_value_czk, 500);
  const inboundMirror = f.db.prepare("SELECT amount, transfer_value_czk FROM transactions WHERE provider='phantom' AND external_id=?")
    .get("kraken-transfer:" + inbound.id);
  closeTo(inboundMirror.amount, -2);
  assert.equal(inboundMirror.transfer_value_czk, null);
});
