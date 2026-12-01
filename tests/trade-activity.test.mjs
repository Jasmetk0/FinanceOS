import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readTradeActivity} from "../lib/server/trade-activity.ts";
import {parseTradeActivity,tradeActivityScope} from "../lib/shared/trade-activity.ts";
test("investment trade evidence aggregates known amounts without converting deposits or missing FX into trades",()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);CREATE TABLE transactions(account_id TEXT,kind TEXT,occurred_at TEXT,amount_czk REAL,raw_json TEXT);INSERT INTO accounts VALUES ('a','brokerage'),('b','cash'),('c','crypto');");
  const insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?)");
  for(const row of [["a","buy","2026-06-01",-100,null],["a","buy","2026-08-31",null,null],["a","sell","2026-08-01",50,null],["c","buy","2026-09-01",-200,null],["a","buy","2026-11-01",10,null],["a","sell","2026-11-30",70,null],["a","sell","2026-11-30",-70,null],["a","buy","2026-12-01",-999,null],["a","buy","2026-05-31",-999,null],["a","deposit","2026-11-01",999,null],["b","buy","2026-11-01",-999,null],["a","buy","2026-11-01",-999,'{"enrichmentOnly":true}']])insert.run(...row);
  const raw=readTradeActivity(db,"2026-12",3),r=parseTradeActivity(raw,3);
  assert.deepEqual(r.previous.buy,{count:2,knownCount:1,unknownCount:1,knownCzk:100});
  assert.deepEqual(r.recent.buy,{count:2,knownCount:1,unknownCount:1,knownCzk:200});
  assert.deepEqual(r.recent.sell,{count:2,knownCount:1,unknownCount:1,knownCzk:70});
  assert.deepEqual(r.previous.sell,{count:1,knownCount:1,unknownCount:0,knownCzk:50});
  assert.ok(raw.rows.every(row=>Object.keys(row).sort().join(",")==="count,kind,knownCount,knownCzk,month"));
 }finally{db.close();}
});
test("trade evidence parser rejects duplicates, invalid counts and unsupported scopes",()=>{
 const row={month:"2026-11",kind:"buy",count:2,knownCount:1,knownCzk:200};
 const raw={schema:"financeos-trade-activity-v1",period:3,currentMonth:"2026-12",rows:[row]};
 for(const rows of [[row,row],[{...row,knownCount:3}],[{...row,knownCzk:NaN}],[{...row,month:"2026-12"}],[{...row,accountId:"private"}],[{...row,count:0}],[{...row,knownCount:0}],[{...row,kind:"deposit"}]])assert.throws(()=>parseTradeActivity({...raw,rows},3),RangeError);
 assert.deepEqual(parseTradeActivity({...raw,rows:[]},3).previous.buy,{count:0,knownCount:0,unknownCount:0,knownCzk:0});
 assert.deepEqual(tradeActivityScope("2027-01",12),{from:"2025-01",split:"2026-01",until:"2027-01",previousTo:"2025-12",recentTo:"2026-12"});
});
