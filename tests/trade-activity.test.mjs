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

test("monthly timeline distinguishes absence of records, missing valuation and known partial amounts",()=>{
 const raw={schema:"financeos-trade-activity-v1",period:3,currentMonth:"2027-01",rows:[
 {month:"2026-07",kind:"buy",count:2,knownCount:1,knownCzk:100},
 {month:"2026-08",kind:"buy",count:1,knownCount:0,knownCzk:0},
 {month:"2026-10",kind:"buy",count:1,knownCount:1,knownCzk:200},
 {month:"2026-11",kind:"buy",count:2,knownCount:2,knownCzk:300},
 {month:"2026-12",kind:"sell",count:1,knownCount:1,knownCzk:50}]};
 const before=JSON.stringify(raw),r=parseTradeActivity(raw,3);
 assert.deepEqual(r.timeline.map(m=>m.month),["2026-07","2026-08","2026-09","2026-10","2026-11","2026-12"]);
 assert.deepEqual(r.timeline[0].buy,{count:2,knownCount:1,unknownCount:1,knownCzk:100});
 assert.deepEqual(r.timeline[1].buy,{count:1,knownCount:0,unknownCount:1,knownCzk:null});
 assert.deepEqual(r.timeline[2].buy,{count:0,knownCount:0,unknownCount:0,knownCzk:null});
 assert.deepEqual(r.regularity.previous,{months:3,buyMonths:2,monthsWithoutBuyRecords:1,fullyPricedBuyMonths:0,longestObservedBuyStreak:2});
 assert.deepEqual(r.regularity.recent,{months:3,buyMonths:2,monthsWithoutBuyRecords:1,fullyPricedBuyMonths:2,longestObservedBuyStreak:2});
 assert.equal(r.timeline.reduce((s,m)=>s+(m.buy.knownCzk??0),0),r.previous.buy.knownCzk+r.recent.buy.knownCzk);
 assert.equal(JSON.stringify(raw),before);
 const empty=parseTradeActivity({...raw,period:12,rows:[]},12);
 assert.equal(empty.timeline.length,24);
 assert.equal(empty.regularity.recent.buyMonths,0);
 assert.equal(empty.regularity.recent.longestObservedBuyStreak,0);
 assert.ok(empty.timeline.every(m=>m.buy.knownCzk===null&&m.sell.knownCzk===null));
});
