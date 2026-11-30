import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createRevisionReadCache} from "../lib/server/revision-read-cache.ts";
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),"financeos-cache-")),path=join(dir,"test.db");
 const a=new DatabaseSync(path),b=new DatabaseSync(path);
 a.exec("PRAGMA journal_mode=WAL;CREATE TABLE values_test(n INTEGER);INSERT INTO values_test VALUES(1)");
 t.after(()=>{b.close();a.close();rmSync(dir,{recursive:true,force:true});});
 let reads=0;
 const read=createRevisionReadCache(db=>{reads++;return {items:db.prepare("SELECT n FROM values_test ORDER BY n").all().map(row=>Number(row.n))};});
 return {a,b,read,count:()=>reads};
}
test("hits reuse frozen results; date and own writes invalidate",t=>{
 const {a,read,count}=fixture(t);const first=read(a,"day1");
 assert.equal(read(a,"day1"),first);assert.equal(count(),1);
 assert.throws(()=>first.items.push(9),TypeError);
 a.exec("INSERT INTO values_test VALUES(2)");
 assert.deepEqual(read(a,"day1").items,[1,2]);
 assert.deepEqual(read(a,"day2").items,[1,2]);assert.equal(count(),3);
});
test("other connection commits invalidate without seeing uncommitted writes",t=>{
 const {a,b,read,count}=fixture(t);read(a,"day");
 b.exec("BEGIN;INSERT INTO values_test VALUES(2)");
 assert.deepEqual(read(a,"day").items,[1]);assert.equal(count(),1);
 b.exec("COMMIT");
 assert.deepEqual(read(a,"day").items,[1,2]);assert.equal(count(),2);
});
test("transaction-local values never survive rollback, including nested savepoint",t=>{
 const {a,read}=fixture(t);read(a,"day");
 a.exec("BEGIN;INSERT INTO values_test VALUES(2);SAVEPOINT inner;INSERT INTO values_test VALUES(3)");
 assert.deepEqual(read(a,"day").items,[1,2,3]);
 a.exec("ROLLBACK TO inner;RELEASE inner");
 assert.deepEqual(read(a,"day").items,[1,2]);a.exec("ROLLBACK");
 assert.deepEqual(read(a,"day").items,[1]);
 a.exec("BEGIN;INSERT INTO values_test VALUES(4)");
 assert.deepEqual(read(a,"day").items,[1,4]);a.exec("COMMIT");
 assert.deepEqual(read(a,"day").items,[1,4]);
});
test("external commit during build is not cached; the build observes one snapshot",t=>{
 const {a,b}=fixture(t);let calls=0;
 const read=createRevisionReadCache(db=>{
   calls++;const one=db.prepare("SELECT COUNT(*) AS n FROM values_test").get().n;
   if(calls===1)b.exec("INSERT INTO values_test VALUES(2)");
   const two=db.prepare("SELECT COUNT(*) AS n FROM values_test").get().n;
   return [one,two];
 });
 assert.deepEqual(read(a,"day"),[1,1]);
 assert.deepEqual(read(a,"day"),[2,2]);assert.equal(calls,2);
 assert.deepEqual(read(a,"day"),[2,2]);assert.equal(calls,2);
});
test("failed builder does not leave transaction open or poison cache",t=>{
 const {a}=fixture(t);let fail=true;
 const read=createRevisionReadCache(db=>{if(fail)throw Error("expected");return db.prepare("SELECT n FROM values_test").get().n;});
 assert.throws(()=>read(a,"day"),/expected/);assert.equal(a.isTransaction,false);
 fail=false;assert.equal(read(a,"day"),1);
});
