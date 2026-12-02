import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readCapitalActivity} from "../lib/server/capital-activity.ts";
import {parseCapitalActivity} from "../lib/shared/capital-activity.ts";
test("capital evidence preserves provider reversals and excludes internal movements, trades and rewards",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,occurred_at TEXT,amount_czk REAL,flow_scope TEXT,raw_json TEXT);INSERT INTO accounts VALUES ('a','brokerage'),('b','cash'),('c','p2p');");
  const insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?)");
  for(const row of [
   ["a","trading212","deposit","2026-06-01",100,"external",null],
   ["a","trading212","withdrawal","2026-08-31",30,"external",null],
   ["c","investown","deposit","2026-09-01",200,"legacy",null],
   ["c","investown","deposit","2026-09-02",-20,"legacy",null],
   ["c","mintos","withdrawal","2026-10-01",-50,"external",null],
   ["c","mintos","withdrawal","2026-10-02",10,"external",null],
   ["a","trading212","deposit","2026-11-01",null,"external",null],
   ["a","trading212","deposit","2026-11-01",999,"legacy",null],
   ["a","trading212","transfer","2026-11-01",999,"unclassified",null],
   ["a","trading212","deposit","2026-11-01",999,"internal",null],
   ["a","trading212","transfer","2026-11-01",999,"internal",null],
   ["a","trading212","income","2026-11-01",999,"external",null],
   ["a","trading212","buy","2026-11-01",-999,"external",null],
   ["a","trading212","deposit","2026-12-01",999,"external",null],
   ["a","trading212","deposit","2026-05-31",999,"external",null],
   ["b","manual","deposit","2026-11-01",999,"external",null],
   ["a","trading212","deposit","2026-11-01",999,"external",'{"enrichmentOnly":true}']
  ])insert.run(...row);
  const raw=readCapitalActivity(db,"2026-12",3),r=parseCapitalActivity(raw,3);
  assert.equal(r.previous.knownNet,70);
  assert.equal(r.previous.hasGaps,false);
  assert.deepEqual(r.recent.deposit,{count:3,knownCount:2,unknownCount:1,knownCzk:180,legacyCount:2});
  assert.deepEqual(r.recent.withdrawal,{count:2,knownCount:2,unknownCount:0,knownCzk:-40,legacyCount:0});
  assert.equal(r.recent.knownNet,140);
  assert.equal(r.recent.unclassified,2);
  assert.equal(r.recent.hasGaps,true);
  assert.ok(raw.rows.every(row=>Object.keys(row).sort().join(",")==="count,kind,knownCount,knownCzk,legacyCount,month"));
 }finally{db.close();}
});
test("capital parser rejects unsupported rows, private fields, duplicates and incorrect scope",()=>{
 const row={month:"2026-11",kind:"deposit",count:2,knownCount:1,knownCzk:100,legacyCount:0};
 const raw={schema:"financeos-capital-activity-v1",period:3,currentMonth:"2026-12",rows:[row]};
 for(const rows of [[row,row],[{...row,legacyCount:3}],[{...row,knownCount:3}],[{...row,knownCzk:Infinity}],[{...row,month:"2026-12"}],[{...row,accountId:"private"}],[{...row,kind:"unclassified"}],[{...row,knownCount:0}],[{...row,kind:"buy"}]])assert.throws(()=>parseCapitalActivity({...raw,rows},3),RangeError);
 const empty=parseCapitalActivity({...raw,rows:[]},3);
 assert.equal(empty.recent.knownNet,null);
 assert.equal(empty.recent.deposit.count,0);
 assert.equal(empty.recent.hasGaps,false);
});
