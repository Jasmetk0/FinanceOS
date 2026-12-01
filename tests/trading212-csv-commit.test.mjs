import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {commitTrading212Csv} from "../lib/server/trading212-csv-commit.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE ledger(id TEXT PRIMARY KEY,amount INTEGER);CREATE TABLE state(key TEXT PRIMARY KEY,value TEXT);INSERT INTO ledger VALUES('original',100);INSERT INTO state VALUES('cursor','old');");
 const snapshot=()=>({ledger:db.prepare("SELECT * FROM ledger ORDER BY id").all(),state:db.prepare("SELECT * FROM state ORDER BY key").all()});
 return {db,snapshot};
}
test("a late SQLite constraint failure restores both ledger and checkpoint",t=>{
 const {db,snapshot}=fixture(t),before=snapshot();
 assert.throws(()=>commitTrading212Csv(db,()=>{
  db.exec("UPDATE ledger SET amount=200 WHERE id='original';INSERT INTO ledger VALUES('new',900);UPDATE state SET value='new' WHERE key='cursor';");
  db.exec("INSERT INTO ledger VALUES('original',123)");
 }),/UNIQUE constraint/);
 assert.deepEqual(snapshot(),before);
 assert.equal(db.isTransaction,false);
 commitTrading212Csv(db,()=>db.exec("INSERT INTO ledger VALUES('new',900);UPDATE state SET value='new' WHERE key='cursor';"));
 assert.equal(db.prepare("SELECT SUM(amount) AS n FROM ledger").get().n,1000);
 assert.equal(db.prepare("SELECT value FROM state").get().value,"new");
});
test("savepoint failure leaves unrelated caller-owned transaction intact",t=>{
 const {db,snapshot}=fixture(t);
 db.exec("BEGIN;INSERT INTO ledger VALUES('outer',200)");
 const before=snapshot();
 assert.throws(()=>commitTrading212Csv(db,()=>{db.exec("DELETE FROM ledger;UPDATE state SET value='bad'");throw Error("injected");}),/injected/);
 assert.deepEqual(snapshot(),before);assert.equal(db.isTransaction,true);
 db.exec("ROLLBACK");assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ledger").get().n,1);
});
