import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readPositionAttribution} from "../lib/server/position-attribution.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT,provider TEXT);
 CREATE TABLE holdings(account_id TEXT,asset_id TEXT,unrealized_pnl_czk REAL);
 CREATE TABLE transactions(account_id TEXT,asset_id TEXT,kind TEXT,amount_czk REAL);
 INSERT INTO accounts VALUES ('a','brokerage'),('b','crypto'),('c','cash');
 INSERT INTO assets VALUES ('x','SAME','X','p'),('y','SAME','Y','q'),('z','CLOSED','Z','p');
 INSERT INTO holdings VALUES ('a','x',100),('b','x',NULL),('b','y',-40),('c','y',999);
 INSERT INTO transactions VALUES ('a','x','dividend',20),('a','x','dividend',-5),('a','x','dividend',NULL),('b','y','fee',-3),('a','z','interest',10),('a',NULL,'fee',-2),('c','y','dividend',999),('a','x','buy',-500);`);
 return db;
}
test("exact identity, partial P/L and signed known sums are kept distinct",t=>{
 const d=readPositionAttribution(fixture(t));
 assert.equal(d.positions.length,3);assert.equal(d.holdingCount,3);assert.equal(d.missingPnlCount,1);
 assert.equal(d.knownPnlCzk,60);assert.equal(d.completePnlCzk,null);
 assert.equal(d.positiveCzk,100);assert.equal(d.negativeCzk,-40);
 assert.equal(d.positions.find(r=>r.assetId==="x").completePnlCzk,null);
 assert.equal(d.positions.find(r=>r.assetId==="y").completePnlCzk,-40);
});
test("signed corrections, missing amounts, closed instruments and unassigned fees are distinct",t=>{
 const d=readPositionAttribution(fixture(t));
 assert.deepEqual(d.totals.dividend,{knownCzk:15,count:3,missing:1});
 assert.deepEqual(d.totals.fee,{knownCzk:-5,count:2,missing:0});
 assert.deepEqual(d.unassigned.fee,{knownCzk:-2,count:1,missing:0});
 const z=d.positions.find(r=>r.assetId==="z");assert.equal(z.holdingCount,0);assert.equal(z.completePnlCzk,null);assert.equal(z.flows.interest.knownCzk,10);
});
test("complete zero is not unknown; empty scope is not complete",t=>{
 const db=fixture(t);db.exec("DELETE FROM holdings; INSERT INTO holdings VALUES ('a','x',0)");
 assert.equal(readPositionAttribution(db).completePnlCzk,0);
 db.exec("DELETE FROM holdings; DELETE FROM transactions");
 const d=readPositionAttribution(db);assert.equal(d.completePnlCzk,null);assert.equal(d.positions.length,0);
});
test("aggregation works inside caller savepoint without writing data",t=>{
 const db=fixture(t);db.exec("SAVEPOINT outer");
 const d=readPositionAttribution(db);assert.equal(d.knownPnlCzk,60);
 db.exec("ROLLBACK TO outer; RELEASE outer");
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,8);
});
