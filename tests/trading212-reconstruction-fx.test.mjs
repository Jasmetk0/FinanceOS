import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { reconstructTrading212Cash } from "../lib/server/trading212-daily-cash.ts";
import { countUnresolvedTradeCash } from "../lib/server/trading212-cash-audit.ts";
import { trading212HistoryTraversalComplete, trading212ExportBackfillComplete } from "../lib/shared/trading212-history-coverage.mjs";

// Run the actual reconstruction, including its SQL, quality decision and snapshot
// persistence. Cash-only fixtures need no market data or application singleton.
const source = readFileSync(new URL("../lib/server/trading212-history.ts", import.meta.url), "utf8");
const wanted = new Set([
  "num", "safeJson", "addDays", "stateKey", "getState", "setState", "mapLimited",
  "quantityDelta", "approximatelyEqual", "listCalendarDays", "syncTrading212DailyHistory",
]);
const ast = ts.createSourceFile("trading212-history.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const functions = ast.statements.filter(node => ts.isFunctionDeclaration(node) && wanted.has(node.name?.text));
assert.equal(functions.length, wanted.size, "Every selected production function must be present");
const calculation = functions.map(node => node.getText(ast).replace(/^export\s+/, "")).join("\n");
const { outputText } = ts.transpileModule(calculation, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const loadCalculation = new Function(
  "getDb", "countUnresolvedTradeCash", "trading212HistoryTraversalComplete", "trading212ExportBackfillComplete",
  "fetchAssetPrices", "Date", "reconstructTrading212Cash", "getCzkRates",
  'const PROVIDER = "trading212"; const MAX_PRICE_ASSETS_PER_SYNC = 40; const FETCH_CONCURRENCY = 4;\n' +
  outputText + "\nreturn syncTrading212DailyHistory;",
);
class FixtureDate extends Date {
  constructor(...args) {
    super(...(args.length ? args : ["2026-12-11T12:00:00.000Z"]));
  }
}
function fixture(t, fetcher = () => { throw Error("Cash-only reconstruction must not fetch market data"); }, rates = async () => ({ EUR:25 })) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, provider TEXT, cash_value_czk REAL, total_value_czk REAL, raw_json TEXT
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY, account_id TEXT, provider TEXT, external_id TEXT,
      occurred_at TEXT, kind TEXT, category TEXT, amount REAL, currency TEXT,
      amount_czk REAL, raw_json TEXT, asset_id TEXT, quantity REAL
    );
    CREATE TABLE assets (
      id TEXT PRIMARY KEY, symbol TEXT, name TEXT, currency TEXT, isin TEXT, listing_symbol TEXT
    );
    CREATE TABLE holdings (id TEXT PRIMARY KEY, account_id TEXT, asset_id TEXT, quantity REAL);
    CREATE TABLE asset_prices (asset_id TEXT, price_date TEXT, close_czk REAL, source TEXT, imported_at TEXT);
    CREATE TABLE snapshots (
      account_id TEXT, recorded_at TEXT, total_value_czk REAL, cash_value_czk REAL,
      invested_value_czk REAL, source TEXT, quality TEXT, raw_json TEXT,
      PRIMARY KEY(account_id, recorded_at)
    );
    CREATE TABLE provider_sync_state (
      provider TEXT, key TEXT, value TEXT, updated_at TEXT, PRIMARY KEY(provider, key)
    );
    INSERT INTO accounts VALUES ('wallet', 'trading212', 3000, 3000, '{"fixture":true}');
    INSERT INTO snapshots VALUES ('wallet','2026-12-11',3000,3000,0,'provider','verified','{"providerFixture":true}');
  `);
  const add = db.prepare(`
    INSERT INTO transactions (id,account_id,provider,external_id,occurred_at,kind,category,amount,currency,amount_czk,raw_json)
    VALUES (?,?,'trading212',?,?,'deposit','cash_in_external',?,?,?,?)
  `);
  add.run("known", "wallet", "cash:known", "2026-12-01T10:00:00.000Z", 500, "CZK", 500, "{}");
  add.run("foreign", "wallet", "cash:foreign", "2026-12-10T10:00:00.000Z", 100, "EUR", null, "{}");
  const setState = db.prepare("INSERT INTO provider_sync_state VALUES('trading212',?,?,'2026-12-11')");
  for (const stream of ["orders", "dividends", "cash"]) setState.run("history_v3:" + stream + ":complete", "true");
  setState.run("card_export_backfill_version", "v3");
  setState.run("card_export_backfill_complete_v3", "true");
  setState.run("card_export_backfill_end_v3", "2015-01-01T00:00:00.000Z");
  const reconstruct = loadCalculation(
    () => db, countUnresolvedTradeCash, trading212HistoryTraversalComplete, trading212ExportBackfillComplete,
    fetcher, FixtureDate, reconstructTrading212Cash, rates,
  );
  const ledger = () => db.prepare("SELECT * FROM transactions ORDER BY id").all();
  const providerSnapshot = () => db.prepare("SELECT * FROM snapshots WHERE source='provider'").all();
  const money = () => db.prepare("SELECT id,provider,cash_value_czk,total_value_czk FROM accounts ORDER BY id").all();
  const snapshots = () => db.prepare("SELECT * FROM snapshots WHERE source='reconstructed' ORDER BY recorded_at").all();
  const metadata = () => JSON.parse(db.prepare("SELECT raw_json FROM accounts WHERE id='wallet'").get().raw_json).financeOsHistoricalReconstruction;
  return { db, add, run: () => reconstruct("wallet"), ledger, providerSnapshot, money, snapshots, metadata };
}

test("missing non-trade FX keeps actual daily reconstruction partial without changing ledger or provider money", async t => {
  const s = fixture(t), before = { ledger: s.ledger(), money: s.money(), provider: s.providerSnapshot() };
  const result = await s.run(), rows = s.snapshots(), metadata = s.metadata();
  // Before the fix this reported complete history and 3000 CZK on every day,
  // even though the second deposit's 2500 CZK did not arrive until 10 December.
  t.diagnostic(JSON.stringify({ cashHistoryComplete: metadata.cashHistoryComplete, openingCashResidualCzk: result.openingCashResidualCzk, firstDay: rows[0] }));
  assert.equal(metadata.cashHistoryComplete, false);
  assert.equal(metadata.unresolvedCashAmounts, 1);
  assert.equal(result.reconstructedDays, 0);
  assert.equal(result.partialDays, 11);
  assert.equal(result.openingCashResidualCzk, 2500, "Known subtotal math is retained but no longer certified complete");
  assert.equal(rows.length, 10, "The existing provider snapshot remains separate");
  assert.ok(rows.every(row => row.quality === "partial"));
  assert.ok(rows.every(row => JSON.parse(row.raw_json).cashHistoryComplete === false));
  assert.ok(rows.every(row => JSON.parse(row.raw_json).unresolvedCashAmounts === 1));
  assert.deepEqual({ ledger: s.ledger(), money: s.money(), provider: s.providerSnapshot() }, before);

  s.db.prepare("UPDATE transactions SET amount_czk=2500 WHERE id='foreign'").run();
  const converted = s.ledger();
  const complete = await s.run(), completeRows = s.snapshots();
  assert.equal(s.metadata().cashHistoryComplete, true);
  assert.equal(s.metadata().unresolvedCashAmounts, 0);
  assert.equal(complete.partialDays, 0);
  assert.equal(complete.reconstructedDays, 11);
  assert.equal(complete.openingCashResidualCzk, 0);
  assert.ok(completeRows.every(row => row.quality === "reconstructed"));
  assert.equal(completeRows.find(row => row.recorded_at === "2026-12-01").cash_value_czk, 500);
  assert.equal(completeRows.find(row => row.recorded_at === "2026-12-09").cash_value_czk, 500);
  assert.equal(completeRows.find(row => row.recorded_at === "2026-12-10").cash_value_czk, 3000);
  assert.deepEqual(s.ledger(), converted);
  assert.deepEqual(s.money(), before.money);
  assert.deepEqual(s.providerSnapshot(), before.provider);
});

test("excluded enrichment and other-account gaps do not block reconstruction; explicit zero stays known", async t => {
  const s = fixture(t);
  s.db.prepare("UPDATE transactions SET amount_czk=2500 WHERE id='foreign'").run();
  s.add.run("enrichment", "wallet", "card-export:duplicate", "2026-12-05", 100, "EUR", null, '{"enrichmentOnly":true}');
  s.add.run("elsewhere", "other", "cash:other", "2026-12-05", 100, "EUR", null, "{}");
  s.add.run("zero", "wallet", "cash:zero", "2026-12-06", 0, "CZK", 0, "{}");
  const before = s.ledger(), result = await s.run();
  assert.equal(s.metadata().cashHistoryComplete, true);
  assert.equal(s.metadata().unresolvedCashAmounts, 0);
  assert.equal(result.partialDays, 0);
  assert.ok(s.snapshots().every(row => row.quality === "reconstructed"));
  assert.deepEqual(s.ledger(), before);
});

test("income and fee FX gaps also block complete cash history and resolving them retains traversal guards", async t => {
  const s = fixture(t);
  s.db.prepare("UPDATE transactions SET amount_czk=2500 WHERE id='foreign'").run();
  s.add.run("income", "wallet", "dividend:unconverted", "2026-12-05", 10, "EUR", null, "{}");
  s.db.prepare("UPDATE transactions SET kind='income',category='dividend' WHERE id='income'").run();
  s.add.run("fee", "wallet", "cash:fee", "2026-12-06", -2, "EUR", null, "{}");
  s.db.prepare("UPDATE transactions SET kind='fee',category='fee' WHERE id='fee'").run();
  await s.run();
  assert.equal(s.metadata().unresolvedTradeCash, 0, "These missing values are outside the trade-only audit");
  assert.equal(s.metadata().cashHistoryComplete, false);
  assert.equal(s.metadata().unresolvedCashAmounts, 2);
  assert.ok(s.snapshots().every(row => row.quality === "partial"));
  s.db.prepare("UPDATE transactions SET amount_czk=amount*25 WHERE id IN ('income','fee')").run();
  s.db.prepare("INSERT INTO provider_sync_state VALUES('trading212','history_v3:cash:recent_cursor','pending','2026-12-11')").run();
  await s.run();
  assert.equal(s.metadata().unresolvedCashAmounts, 0);
  assert.equal(s.metadata().cashHistoryComplete, false, "A pending cursor still prevents complete reconstruction");
  assert.ok(s.snapshots().every(row => row.quality === "partial"));
  s.db.prepare("DELETE FROM provider_sync_state WHERE key='history_v3:cash:recent_cursor'").run();
  await s.run();
  assert.equal(s.metadata().cashHistoryComplete, true);
  // 500 + 2500 in deposits, 250 in income and a 50 fee. The original
  // 3000 balance is no longer consistent after adding these movements.
  assert.equal(s.metadata().openingCashResidualCzk,-200);
  assert.ok(s.snapshots().every(row => row.quality === "partial"));
  s.db.exec("UPDATE accounts SET cash_value_czk=3200,total_value_czk=3200 WHERE id='wallet'; UPDATE snapshots SET cash_value_czk=3200,total_value_czk=3200 WHERE source='provider'");
  await s.run();
  assert.equal(s.metadata().openingCashResidualCzk,0);
  assert.ok(s.snapshots().every(row => row.quality === "reconstructed"));
  s.add.run("review", "wallet", "order:review", "2026-12-07", 100, "EUR", null, "{}");
  s.db.prepare("UPDATE transactions SET kind='adjustment',category='trading212_order_review' WHERE id='review'").run();
  await s.run();
  assert.equal(s.metadata().unresolvedCashAmounts, 0, "Quarantined non-trade evidence is excluded from cash reconstruction");
  assert.equal(s.metadata().unresolvedOrderEvents, 1);
  assert.equal(s.metadata().cashHistoryComplete, false, "Existing order review still prevents complete reconstruction");
  assert.ok(s.snapshots().every(row => row.quality === "partial"));
});

function addHolding(db, id, quantity = 1) {
  db.prepare("INSERT INTO assets VALUES(?,?,?,'USD',NULL,NULL)").run(id,id,id);
  db.prepare("INSERT INTO holdings VALUES(?,'wallet',?,?)").run(id,id,quantity);
  db.prepare(`INSERT INTO transactions (id,account_id,provider,external_id,occurred_at,kind,amount,currency,amount_czk,asset_id,quantity,raw_json)
    VALUES(?,'wallet','trading212',?,'2026-12-01','transfer',0,'CZK',0,?,1,'{}')`).run(id,id,id);
  db.exec("UPDATE transactions SET amount_czk=2500 WHERE id='foreign'");
}

test("multi-batch price recovery reaches the 41st symbol and fills an earlier history even with a recent close",async t=>{
  const calls=[];
  const s=fixture(t,async(asset,from)=>{calls.push([asset.id,from]);return {imported:0};});
  for(let i=0;i<45;i++) addHolding(s.db,"asset"+String(i).padStart(2,"0"));
  s.db.exec("INSERT INTO asset_prices VALUES ('asset44','2026-12-10',200,'CSV','2026-12-11')");
  await s.run();
  assert.equal(calls.length,40);
  await s.run();
  assert.equal(new Set(calls.map(c=>c[0])).size,45);
  assert.deepEqual(calls[40],["asset40","2026-12-01"]);
  assert.deepEqual(calls[44],["asset44","2026-12-01"]);
});

test("split-adjusted closes use historical units, Friday covers the weekend and a missing Monday breaks valuation",async t=>{
  const s=fixture(t,async()=>({imported:0}));
  addHolding(s.db,"a",2);
  s.db.exec(`
    INSERT INTO provider_sync_state VALUES('trading212','daily_history:splits:a',
      '{"items":[{"date":"2020-01-01","ratio":5},{"date":"2026-12-03","ratio":2}]}','2026-12-11');
    INSERT INTO asset_prices VALUES
      ('a','2026-12-01',50,'yahoo:AA','2026-12-09'),
      ('a','2026-12-02',102,'CSV','2026-12-09'),
      ('a','2026-12-03',52,'yahoo:AA','2026-12-09'),
      ('a','2026-12-04',53,'yahoo:AA','2026-12-09'),
      ('a','2026-12-08',55,'yahoo:AA','2026-12-09'),
      ('a','2026-12-09',0,'CSV','2026-12-09'),
      ('a','2026-12-10',56,'CSV','2026-12-11');
  `);
  const result=await s.run(), rows=s.snapshots();
  assert.equal(result.quantityMismatchCount,0);
  assert.deepEqual(rows.map(r=>r.quality==="partial"?null:r.invested_value_czk),
    [100,102,104,106,106,106,null,110,null,112]);
  assert.equal(rows[0].total_value_czk,600);
  assert.equal(rows.at(-1).total_value_czk,3112);
  assert.deepEqual(JSON.parse(rows[6].raw_json).missingPrices,["a"]);
  assert.equal(s.providerSnapshot()[0].total_value_czk,3000);
});

test("unexplained cash and positions without transactions never produce complete historical totals",async t=>{
  const s=fixture(t);
  s.db.exec("UPDATE transactions SET amount_czk=2400 WHERE id='foreign'");
  await s.run();
  assert.ok(s.snapshots().every(r=>r.quality==="partial"));
  s.db.exec("UPDATE transactions SET amount_czk=2500 WHERE id='foreign'; INSERT INTO holdings VALUES('h','wallet','missing',2)");
  const result=await s.run();
  assert.equal(result.quantityMismatchCount,1);
  assert.ok(s.snapshots().every(r=>r.quality==="partial"));
});

test("failed replacement rolls back the entire prior reconstruction, including metadata",async t=>{
  const s=fixture(t);
  await s.run();
  const before=s.snapshots(), metadata=s.metadata();
  s.db.exec(`CREATE TRIGGER stop_rebuild BEFORE INSERT ON snapshots WHEN NEW.recorded_at='2026-12-06'
    BEGIN SELECT RAISE(ABORT,'injected error'); END`);
  await assert.rejects(s.run(),/injected error/);
  assert.deepEqual(s.snapshots(),before);
  assert.deepEqual(s.metadata(),metadata);
});

test("a missing single midweek close is retried without a weekend retry loop or duplicate enrichment units", async t=>{
  const calls=[];
  const s=fixture(t,async(asset,from)=>{
    calls.push([asset.id,from]);
    return {imported:6};
  });
  addHolding(s.db,"a");
  s.db.exec(`INSERT INTO transactions (id,account_id,provider,external_id,occurred_at,kind,amount,currency,amount_czk,asset_id,quantity,raw_json)
    VALUES ('info','wallet','trading212','info','2026-12-01','transfer',0,'CZK',0,'a',1,'{"enrichmentOnly":true}')`);
  for (const day of ["01","02","03","04","07","09","10"]) {
    s.db.prepare("INSERT INTO asset_prices VALUES ('a',?,5,'CSV','2026-12-11')").run("2026-12-"+day);
  }
  const first=await s.run();
  assert.equal(first.quantityMismatchCount,0);
  assert.deepEqual(calls,[["a","2026-12-07"]]);
  assert.equal(s.snapshots().find(d=>d.recorded_at==="2026-12-08").quality,"partial");
  await s.run();
  assert.equal(calls.length,1);
  s.db.exec("INSERT INTO asset_prices VALUES ('a','2026-12-08',6,'CSV','2026-12-11')");
  await s.run();
  assert.equal(s.snapshots().find(d=>d.recorded_at==="2026-12-08").invested_value_czk,6);
  assert.equal(calls.length,1);
});

test("Trading 212 split exchange and the same Yahoo ratio move units once and do not invent cash",async t=>{
  const s=fixture(t,async()=>({imported:0}));
  addHolding(s.db,"sec",3);
  const put=s.db.prepare(`INSERT INTO transactions
    (id,account_id,provider,external_id,occurred_at,kind,category,amount,currency,amount_czk,asset_id,quantity,raw_json)
    VALUES (?,'wallet','trading212',?,'2026-12-03','adjustment','trading212_stock_split',0,'CZK',0,'sec',?,'{}')`);
  put.run("s","order:s",-1);put.run("b","order:b",3);
  s.db.exec(`INSERT INTO asset_prices VALUES
    ('sec','2026-12-01',20,'yahoo:AA','2026-12-07'),('sec','2026-12-02',60,'CSV','2026-12-07'),
    ('sec','2026-12-03',20,'yahoo:AA','2026-12-07')`);
  for(const withMarketSplit of [false,true]){
    if(withMarketSplit)s.db.exec(`INSERT INTO provider_sync_state VALUES('trading212','daily_history:splits:sec',
      '{"items":[{"date":"2026-12-03","ratio":3}]}','2026-12-11')`);
    const data=await s.run();
    assert.equal(data.quantityMismatchCount,0);
    assert.deepEqual(s.snapshots().slice(0,3).map(row=>[row.cash_value_czk,row.invested_value_czk,row.quality]),
      [[500,60,"reconstructed"],[500,60,"reconstructed"],[500,60,"reconstructed"]]);
  }
  s.db.exec(`UPDATE provider_sync_state SET value='{"items":[{"date":"2026-12-03","ratio":4}]}' WHERE key='daily_history:splits:sec'`);
  assert.equal((await s.run()).quantityMismatchCount,1);
  assert.ok(s.snapshots().every(row=>row.quality==="partial"));
});

test("cash-only FX gains follow the native balance, even on days without transactions", async t=>{
  let unavailable=false;
  const s=fixture(t,undefined,async date=>{
    if(unavailable)return {};
    return {EUR:date<"2026-12-05"?24:date<"2026-12-08"?24.5:25};
  });
  s.db.exec("UPDATE transactions SET amount_czk=2400,occurred_at='2026-12-02' WHERE id='foreign'");
  const before=s.ledger();
  const first=await s.run();
  assert.equal(first.openingCashResidualCzk,0);
  assert.equal(first.partialDays,0);
  assert.deepEqual(s.snapshots().map(row=>row.cash_value_czk),
    [500,2900,2900,2900,2950,2950,2950,3000,3000,3000]);
  assert.deepEqual(JSON.parse(s.snapshots()[4].raw_json).cashBalances,{CZK:500,EUR:100});
  assert.deepEqual(s.ledger(),before);
  // A prior fixing is valid only on its recorded date and for the same currency.
  unavailable=true;
  s.db.exec("DELETE FROM snapshots WHERE recorded_at='2026-12-06'");
  const retry=await s.run();
  assert.equal(retry.partialDays,1);
  assert.equal(retry.openingCashResidualCzk,0);
  assert.equal(s.snapshots()[4].cash_value_czk,2950);
  assert.deepEqual(JSON.parse(s.snapshots()[5].raw_json).missingCashRates,["EUR"]);
  assert.equal(s.snapshots()[5].quality,"partial");
  assert.equal(s.snapshots()[6].cash_value_czk,2950);
  assert.deepEqual(s.ledger(),before);
  assert.equal(s.providerSnapshot()[0].cash_value_czk,3000);
  s.db.exec("UPDATE accounts SET raw_json=json_set(raw_json,'$.financeOsHistoricalReconstruction.lastDate','2026-12-10')");
  assert.equal((await s.run()).openingCashResidualCzk,null,"yesterday's broker-day rate cannot fill today's gap");
});

test("reconciled conversions move native units once and release FX exposure after closing",async t=>{
  const s=fixture(t,undefined,async date=>({EUR:date<"2026-12-04"?24:25,USD:20}));
  s.db.exec("UPDATE transactions SET amount_czk=2400,occurred_at='2026-12-02' WHERE id='foreign'");
  s.add.run("out","wallet","cash:out","2026-12-05",-100,"EUR",-2500,"{}");
  s.add.run("in","wallet","cash:in","2026-12-05",125,"USD",2500,"{}");
  s.db.exec("UPDATE transactions SET kind='transfer',category='currency_conversion' WHERE id IN ('out','in')");
  const result=await s.run();
  assert.equal(result.partialDays,0);
  assert.equal(result.openingCashResidualCzk,0);
  assert.deepEqual(JSON.parse(s.snapshots()[4].raw_json).cashBalances,{CZK:500,USD:125});
  assert.deepEqual(s.snapshots().map(r=>r.cash_value_czk),[500,2900,2900,3000,3000,3000,3000,3000,3000,3000]);
  s.db.exec("UPDATE accounts SET cash_value_czk=4500");
  assert.equal((await s.run()).openingCashResidualCzk,1500);
  assert.equal(s.snapshots()[0].cash_value_czk,500,"a mismatch today is not dated historic capital");
  assert.ok(s.snapshots().every(r=>r.quality==="partial"));
});

test("a missing FX quote does not invalidate later days, closed balances or a CZK-only history",async t=>{
  const s=fixture(t,undefined,async date=>date==="2026-12-07" ? {} : {EUR:25});
  s.db.exec("UPDATE transactions SET amount_czk=2500,occurred_at='2026-12-02' WHERE id='foreign'");
  const result=await s.run();
  assert.equal(result.partialDays,1);
  assert.equal(s.snapshots()[6].quality,"partial");
  assert.equal(s.snapshots()[7].quality,"reconstructed");
  assert.equal(s.metadata().missingCashRateDays,1);
  s.db.exec("UPDATE transactions SET amount_czk=2499 WHERE id='foreign'");
  await s.run();
  assert.equal(s.metadata().cashConversionMismatches,1);
  assert.ok(s.snapshots().every(r=>r.quality==="partial"));
});
