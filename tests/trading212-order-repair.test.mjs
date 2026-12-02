import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {isExplicitNonTrade,repairTrading212OrderSemantics,invalidateTrading212OrderHistory} from "../lib/server/trading212-order-repair.ts";
test("only explicit nontrade fill types are quarantined",()=>{
 for(const type of ["STOCK_SPLIT","FOP","SPIN_OFF","CASH_AND_STOCK_ACQUISITION","FUTURE_TYPE"])assert.equal(isExplicitNonTrade(type),true);
 for(const type of ["TRADE",null,undefined,""," "])assert.equal(isExplicitNonTrade(type),false);
});
test("legacy order repair retains raw and original values, downgrades derived snapshots only, is idempotent",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,provider TEXT,external_id TEXT,kind TEXT,category TEXT,flow_scope TEXT,amount REAL,quantity REAL,raw_json TEXT);
 CREATE TABLE snapshots(account_id TEXT,source TEXT,quality TEXT);
 INSERT INTO transactions VALUES
 ('s','a','trading212','order:1','buy',NULL,'legacy',-123,4,'{"fill":{"type":"STOCK_SPLIT"}}'),
 ('t','a','trading212','order:2','sell',NULL,'legacy',500,2,'{"fill":{"type":"TRADE"}}'),
 ('m','b','trading212','order:3','buy',NULL,'legacy',-50,1,NULL),
 ('x','b','trading212','order:4','buy','custom','legacy',-50,1,'{"fill":{"type":"FOP"}}'),
 ('e','b','trading212','order:5','buy',NULL,'legacy',-50,1,'{"fill":{"type":"FOP"},"financeOsCustom":true}');
 INSERT INTO snapshots VALUES ('a','reconstructed','reconstructed'),('a','provider','verified'),('b','reconstructed','reconstructed');`);
 const before=db.prepare("SELECT id,amount,quantity,raw_json FROM transactions ORDER BY id").all();
 assert.deepEqual(repairTrading212OrderSemantics(db),{changed:1,downgraded:1});
 assert.deepEqual(repairTrading212OrderSemantics(db),{changed:0,downgraded:0});
 assert.deepEqual(db.prepare("SELECT id,amount,quantity,raw_json FROM transactions ORDER BY id").all(),before);
 assert.equal(db.prepare("SELECT kind FROM transactions WHERE id='s'").get().kind,"adjustment");
 assert.deepEqual(db.prepare("SELECT quality FROM snapshots ORDER BY rowid").all().map(r=>r.quality),["partial","verified","reconstructed"]);
 assert.equal(invalidateTrading212OrderHistory(db,"b"),1);
});
