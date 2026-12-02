import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {readPurchaseBudgetData,readCachedPurchaseBudgetData} from "../lib/server/purchase-budget-data.ts";
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),"financeos-budget-cache-")),path=join(dir,"test.db");
 const a=new DatabaseSync(path),b=new DatabaseSync(path);
 t.after(()=>{b.close();a.close();rmSync(dir,{recursive:true,force:true});});
 a.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT,provider TEXT);
 CREATE TABLE holdings(id TEXT PRIMARY KEY,asset_id TEXT,market_value_czk REAL);
 CREATE TABLE transactions(id TEXT PRIMARY KEY,kind TEXT,asset_id TEXT,amount_czk REAL);
 INSERT INTO assets VALUES('a','AAA','Alpha','manual'),('b','BBB','Beta','manual');
 INSERT INTO holdings VALUES('h','a',1000),('i','b',NULL);
 INSERT INTO transactions VALUES('t','buy','a',-100),('u','buy','a',NULL),('v','buy',NULL,-30),('w','sell','a',120);`);
 return {a,b};
}
test("purchase budget revision cache reuses immutable equivalent values and invalidates on own writes",t=>{
 const {a}=fixture(t),first=readCachedPurchaseBudgetData(a);
 assert.deepEqual(first,readPurchaseBudgetData(a));
 assert.equal(readCachedPurchaseBudgetData(a),first);
 assert.throws(()=>first.positions[0].knownBuyCzk=0,TypeError);
 a.exec("INSERT INTO transactions VALUES('x','buy','a',-25)");
 const second=readCachedPurchaseBudgetData(a);
 assert.notEqual(second,first);assert.deepEqual(second,readPurchaseBudgetData(a));
 assert.equal(second.positions[0].knownBuyCzk,125);
 a.exec("UPDATE holdings SET market_value_czk=1500 WHERE id='h'");
 assert.equal(readCachedPurchaseBudgetData(a).positions[0].marketCzk,1500);
 a.exec("UPDATE assets SET symbol='ZZZ' WHERE id='a'");
 assert.deepEqual(readCachedPurchaseBudgetData(a),readPurchaseBudgetData(a));
});
test("purchase budget revision cache respects external commits and transaction rollback",t=>{
 const {a,b}=fixture(t),first=readCachedPurchaseBudgetData(a);
 b.exec("BEGIN; UPDATE transactions SET amount_czk=-200 WHERE id='t'");
 assert.equal(readCachedPurchaseBudgetData(a),first);
 b.exec("COMMIT");
 assert.equal(readCachedPurchaseBudgetData(a).positions[0].knownBuyCzk,200);
 a.exec("BEGIN; UPDATE transactions SET amount_czk=-300 WHERE id='t'");
 assert.equal(readCachedPurchaseBudgetData(a).positions[0].knownBuyCzk,300);
 a.exec("ROLLBACK");
 assert.equal(readCachedPurchaseBudgetData(a).positions[0].knownBuyCzk,200);
 a.exec("BEGIN; DELETE FROM transactions WHERE id='v'; COMMIT");
 assert.equal(readCachedPurchaseBudgetData(a).unassignedBuyCount,0);
 assert.deepEqual(readCachedPurchaseBudgetData(a),readPurchaseBudgetData(a));
});
