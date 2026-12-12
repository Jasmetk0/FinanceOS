import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {getHistoryGapReview,readHistoryGapReview} from "../lib/server/history-gap-review.ts";

function fixture(t) {
  const db=new DatabaseSync(":memory:"); t.after(()=>db.close());
  db.exec(`CREATE TABLE accounts(id TEXT,name TEXT,type TEXT,provider TEXT);
    INSERT INTO accounts VALUES ('a','Invest','brokerage','trading212'),('k','Kraken','crypto','kraken'),('c','Cash','bank','manual');
    CREATE TABLE assets(id TEXT,symbol TEXT);
    INSERT INTO assets VALUES ('s','SAMPLE'),('coin','USDC');
    CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL,UNIQUE(asset_id,price_date));
    CREATE TABLE transactions(id TEXT,account_id TEXT,provider TEXT,kind TEXT,category TEXT,
      flow_scope TEXT,currency TEXT,amount REAL,amount_czk REAL,transfer_value_czk REAL,asset_id TEXT,
      occurred_at TEXT,quantity REAL,raw_json TEXT DEFAULT 'PRIVATE DATA',fee REAL);`);
  return db;
}

test("unresolved movements keep missing values, account vs portfolio scope and recorded date", t=>{
  const db=fixture(t);
  db.exec(`INSERT INTO transactions VALUES
    ('secret-1','a','trading212','deposit','cash_in_unclassified','unclassified','CZK',300,300,NULL,NULL,'2026-03-01T00:10:00+02:00',NULL,'PRIVATE DATA',NULL),
    ('secret-2','a','trading212','adjustment','trading212_order_review','unclassified','CZK',0,NULL,NULL,'s','2026-03-02',NULL,'PRIVATE DATA',NULL),
    ('secret-3','k','kraken','transfer','wallet_transfer_out_unclassified','unclassified','USDC',-42,0,NULL,'coin','2026-03-03',-43,'PRIVATE DATA',1),
    ('secret-4','k','kraken','transfer','wallet_transfer_in_unclassified','unclassified','USDC',40,NULL,900,'coin','2026-03-04',40,'PRIVATE DATA',NULL),
    ('secret-5','c','manual','deposit','cash_in_unclassified','unclassified','CZK',4,4,NULL,NULL,'2026-02-26',NULL,NULL,NULL),
    ('secret-6','a','trading212','deposit','external','external','CZK',3,3,NULL,NULL,'2026-02-27',NULL,NULL,NULL),
    ('secret-7','a','trading212','transfer','internal_transfer','internal','CZK',0,NULL,NULL,NULL,'2026-03-05',NULL,NULL,NULL);`);
  db.exec("INSERT INTO asset_prices VALUES ('coin','2026-03-03',24),('coin','2026-03-05',18),('s','2026-03-04',100)");
  const result=readHistoryGapReview(db,"2026-03-06");
  assert.equal(result.total,5);
  assert.equal(result.first,"2026-03-01");
  const [deposit,order,wallet,transfer]=result.groups;
  assert.equal(deposit.knownCzk,300);
  assert.equal(order.items[0].amount,null);
  assert.equal(order.missingCzk,1);
  assert.equal(wallet.knownCzk,900);
  assert.equal(wallet.missingCzk,1);
  assert.deepEqual(wallet.items.map(x=>[x.amount,x.czk,x.accountGap,x.portfolioGap]),[[-42,null,true,true],[40,900,false,true]]);
  assert.deepEqual(wallet.items.map(x=>[x.closeEstimateCzk,x.balanceChange,x.fee,x.feeEstimateCzk]),
    [[-1008,-43,1,24],[null,40,null,null]]);
  assert.equal(readHistoryGapReview(db,"2026-03-03").groups[2].items[0].closeEstimateCzk,null);
  db.exec("UPDATE transactions SET fee=0.2 WHERE id='secret-3'");
  assert.equal(readHistoryGapReview(db).groups[2].items[0].fee,null);
  assert.equal(db.prepare("SELECT transfer_value_czk FROM transactions WHERE id='secret-3'").get().transfer_value_czk,null);
  assert.equal(transfer.items[0].accountGap,true);
  assert.equal(transfer.items[0].portfolioGap,false);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|secret/);
});

test("bounded detail retains full totals and counts one stock exchange per verified pair",t=>{
  const db=fixture(t);
  db.exec(`INSERT INTO transactions VALUES
    ('a','a','trading212','adjustment','trading212_stock_split','internal','CZK',0,0,NULL,'s','2026-03-02',-1,NULL,NULL),
    ('b','a','trading212','adjustment','trading212_stock_split','internal','CZK',0,0,NULL,'s','2026-03-02',3,NULL,NULL),
    ('c','a','trading212','adjustment','trading212_distribution_payout','internal','CZK',4,4,NULL,'s','2026-03-03',NULL,NULL,NULL);`);
  const empty=readHistoryGapReview(db);
  assert.equal(empty.total,0);
  assert.equal(empty.splits,1);
  assert.equal(empty.payouts,1);
  const add=db.prepare("INSERT INTO transactions VALUES (?,'a','trading212','deposit','cash_in_unclassified','unclassified','CZK',10,10,NULL,NULL,'2026-01-03',NULL,NULL,NULL)");
  for(let i=0;i<60;i++)add.run(String(i));
  const result=readHistoryGapReview(db);
  assert.equal(result.total,60);
  assert.equal(result.groups[0].items.length,50);
  assert.equal(result.groups[0].knownCzk,600);
});

test("reopening History reuses the result only until a database change, including rollback",t=>{
  const db=fixture(t);
  const empty=getHistoryGapReview(db);
  assert.equal(empty.total,0);
  assert.equal(getHistoryGapReview(db),empty);
  db.exec("INSERT INTO transactions VALUES ('p','a','trading212','deposit','cash_in_unclassified','unclassified','CZK',10,10,NULL,NULL,'2026-01-03',NULL,NULL,NULL)");
  const pending=getHistoryGapReview(db);
  assert.equal(pending.total,1);
  assert.equal(getHistoryGapReview(db),pending);
  assert.ok(Object.isFrozen(pending.groups[0].items[0]));
  const resolve="UPDATE transactions SET category='external_deposit', flow_scope='external' WHERE id='p'";
  db.exec("BEGIN;"+resolve);
  assert.equal(getHistoryGapReview(db).total,0);
  db.exec("ROLLBACK");
  assert.equal(getHistoryGapReview(db).total,1);
  db.exec(resolve);
  assert.equal(getHistoryGapReview(db).total,0);
});
