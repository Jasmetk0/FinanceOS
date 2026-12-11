import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {readFile, writeFile, mkdir} from "node:fs/promises";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";

const BASE = "e3e54a4c3f367812a5773d55c2816396b745e32f";
const CANDIDATE = "944a9640064e2cdcc3af79510f38a58b4d04411f";
const BASE_URL = "http://127.0.0.1:3000";
const TABLES = {
  accounts:"accounts", assets:"assets", holdings:"holdings", transactions:"transactions",
  snapshots:"snapshots", assetPrices:"asset_prices", providerSyncState:"provider_sync_state",
  krakenTradeLedger:"kraken_trade_ledger", planTargets:"plan_targets",
  planSettings:"plan_settings", investmentJournal:"investment_journal", connections:"connections",
};
const SOURCE = "Synthetic installed desktop rehearsal";

async function jsonFile(file) { return JSON.parse(await readFile(file, "utf8")); }
async function save(file, value) { await writeFile(file, JSON.stringify(value, null, 2) + "\n"); }
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
  return value;
}
function rows(values) {
  assert.ok(Array.isArray(values), "Expected an export collection");
  return values.map(value => JSON.stringify(ordered(value))).sort();
}
function compareCollections(expected, actual, mode = "exact") {
  let scopedBackfills = 0;
  for (const name of Object.keys(TABLES)) {
    let source = expected[name];
    assert.ok(Array.isArray(source), "Missing expected collection: " + name);
    if (name === "transactions" && mode === "startup") {
      source = source.map(row => {
        assert.equal(row.provider, "manual");
        assert.equal(row.source_label, SOURCE);
        assert.equal(row.flow_scope, "legacy");
        scopedBackfills++;
        return {...row, flow_scope:"not_applicable"};
      });
    }
    assert.deepEqual(rows(actual[name]), rows(source), "Financial collection changed: " + name);
  }
  if (mode === "startup") assert.equal(scopedBackfills, 2, "Only the two known fixture manual legacy scopes may migrate");
  return {collections:Object.keys(TABLES).length, scopedManualBackfills:scopedBackfills};
}
async function request(path, body) {
  const response = await fetch(BASE_URL + path, {
    cache:"no-store", signal:AbortSignal.timeout(20000),
    ...(body === undefined ? {} : {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)}),
  });
  const text = await response.text();
  assert.equal(response.status, 200, path + " returned " + response.status + ": " + text.slice(0, 1000));
  return text;
}
async function exported() { return JSON.parse(await request("/api/export")); }
function assertFixture(backup) {
  assert.equal(backup.version, 2);
  assert.equal(backup.schemaVersion, 2);
  assert.deepEqual(backup.connections, []);
  assert.ok(backup.accounts.every(row => row.provider === "manual"), "The rehearsal cannot contain broker accounts");
  const account = backup.accounts.find(row => row.external_id === "balance:desktop-rehearsal");
  assert.ok(account, "Synthetic balance was lost");
  assert.equal(account.total_value, 10000.25);
  assert.equal(account.total_value_czk, 10000.25);
  assert.equal(account.currency, "CZK");
  assert.equal(backup.transactions.length, 2);
  const transactions = [...backup.transactions].sort((a,b) => a.kind.localeCompare(b.kind));
  assert.deepEqual(transactions.map(row => [row.kind,row.amount,row.amount_czk,row.currency,row.source_label]), [
    ["expense",-234.56,-234.56,"CZK",SOURCE],
    ["income",1234.56,1234.56,"CZK",SOURCE],
  ]);
  assert.ok(backup.snapshots.length > 0);
}
async function checkApplication() {
  const health = JSON.parse(await request("/api/health"));
  assert.equal(health.ok, true);
  assert.equal(health.app, "FinanceOS");
  assert.equal(health.preview, false);
  const html = await request("/");
  assert.match(html, /Přehled majetku/);
  assert.doesNotMatch(html, /<span data-finance-preview=""/);
  const balances = JSON.parse(await request("/api/manual/balance"));
  assert.ok(balances.balances.some(row => row.externalId === "balance:desktop-rehearsal" && row.valueCzk === 10000.25));
  return {health, dashboardStatus:200, dashboardBytes:Buffer.byteLength(html), syntheticBalanceCzk:10000.25};
}
function databaseCollections(file) {
  const db = new DatabaseSync(file, {readOnly:true});
  try {
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    return Object.fromEntries(Object.entries(TABLES).map(([name,table]) => [name, db.prepare("SELECT * FROM " + table).all()]));
  } finally { db.close(); }
}

const [command, ...args] = process.argv.slice(2);
if (command === "seed") {
  const before = await exported();
  assert.deepEqual(before.connections, []);
  assert.deepEqual(before.transactions, []);
  assert.ok(before.accounts.every(row => row.provider === "manual"));
  await request("/api/manual/balance", {externalId:"balance:desktop-rehearsal",name:"Desktop rehearsal cash",kind:"cash",value:10000.25,currency:"CZK"});
  await request("/api/manual/transaction", {kind:"income",amount:1234.56,currency:"CZK",occurredAt:"2026-01-02T12:00:00.000Z",category:"salary",sourceLabel:SOURCE,note:"Synthetic lifecycle income"});
  await request("/api/manual/transaction", {kind:"expense",amount:234.56,currency:"CZK",occurredAt:"2026-01-03T12:00:00.000Z",category:"living",sourceLabel:SOURCE,note:"Synthetic lifecycle expense"});
  const backup = await exported();
  assertFixture(backup);
  const application = await checkApplication();
  await save(args[0], backup);
  console.log(JSON.stringify({ok:true,command,application,counts:Object.fromEntries(Object.keys(TABLES).map(name=>[name,backup[name].length]))}));
} else if (command === "verify") {
  const [expectedFile, outputFile, mode = "exact"] = args;
  assert.ok(["exact","startup"].includes(mode));
  const expected = await jsonFile(expectedFile), actual = await exported();
  assertFixture(actual);
  const comparison = compareCollections(expected, actual, mode);
  const application = await checkApplication();
  await save(outputFile, actual);
  console.log(JSON.stringify({ok:true,command,application,comparison}));
} else if (command === "backup") {
  const [backupFile, expectedFile] = args;
  const actual = await jsonFile(backupFile), expected = await jsonFile(expectedFile);
  assertFixture(actual);
  const comparison = compareCollections(expected, actual);
  console.log(JSON.stringify({ok:true,command,comparison}));
} else if (command === "checkpoint") {
  const [client, checkpoint, expectedFile, outputFile] = args;
  const {inspectCheckpoint} = await import(pathToFileURL(join(resolve(client),"scripts","inspect-checkpoint.mjs")).href);
  const inspection = await inspectCheckpoint(checkpoint);
  assert.equal(inspection.integrity, "ok");
  assert.equal(inspection.foreignKeys, "ok");
  assert.equal(inspection.standalone, true);
  assert.equal(inspection.manifest.previousBuiltRevision, BASE);
  assert.equal(inspection.manifest.requestedRevision, CANDIDATE);
  const comparison = compareCollections(await jsonFile(expectedFile), databaseCollections(checkpoint));
  await save(outputFile, {inspection,comparison});
  console.log(JSON.stringify({ok:true,command,sha256:inspection.sha256,manifest:inspection.manifest,comparison}));
} else if (command === "recovery-copy") {
  const [client, checkpoint, outputFile] = args;
  const {createRecoveryRehearsal} = await import(pathToFileURL(join(resolve(client),"scripts","recovery-rehearsal.mjs")).href);
  const result = await createRecoveryRehearsal(checkpoint);
  await save(outputFile, result);
  console.log(JSON.stringify(result));
} else if (command === "docs") {
  const [client, directory] = args;
  const file = join(resolve(client),"node_modules","next","dist","docs","app","api-reference","cli","next.md");
  const contents = await readFile(file, "utf8");
  const pkg = JSON.parse(await readFile(join(resolve(client),"node_modules","next","package.json"),"utf8"));
  assert.equal(pkg.version, "16.5.0");
  const start = contents.indexOf("### " + String.fromCharCode(96) + "next build");
  const end = contents.indexOf("### " + String.fromCharCode(96) + "next info", start);
  assert.ok(start >= 0 && end > start);
  const excerpt = contents.slice(start,end);
  await mkdir(directory, {recursive:true});
  await writeFile(join(directory,"installed-next-cli-build-start.md"), excerpt);
  console.log(JSON.stringify({ok:true,command,version:pkg.version,sha256:createHash("sha256").update(contents).digest("hex"),excerpt}));
} else {
  throw new Error("Unknown desktop rehearsal evidence command");
}
