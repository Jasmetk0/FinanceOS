import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { prepareKrakenHistory, committedKrakenCloses, writeKrakenHistory } from "../lib/server/kraken-daily-history.ts";
import { commitKrakenSync } from "../lib/server/kraken-sync-commit.ts";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE assets(id TEXT,provider TEXT,external_id TEXT);
    INSERT INTO assets VALUES ('btc','kraken','XXBT'),('eur','kraken','ZEUR');
    CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close REAL,currency TEXT,close_czk REAL,source TEXT,imported_at TEXT, UNIQUE(asset_id,price_date));
    CREATE TABLE transactions(account_id TEXT,provider TEXT,external_id TEXT,raw_json TEXT);
    INSERT INTO transactions VALUES ('wallet','kraken','trade:fill','{}'), ('other','kraken','ledger:d','{}');
    CREATE TABLE kraken_trade_ledger(account_id TEXT,ledger_id TEXT,raw_json TEXT);
    CREATE TABLE snapshots(account_id TEXT,recorded_at TEXT,total_value_czk REAL,cash_value_czk REAL,invested_value_czk REAL,source TEXT,quality TEXT,raw_json TEXT,UNIQUE(account_id,recorded_at));
    INSERT INTO snapshots VALUES('wallet','2026-01-03',777,10,767,'provider','verified','{}');
  `);
  const options = {
    account:"wallet", today:"2026-01-05", completeScan:true, unrestricted:true, spot:true, offset:0,
    incoming:[
      ["fee", {type:"withdrawal", asset:"XXBT", time:time(4), amount:"-0.4", fee:"0.1", balance:"0.5"}],
      ["coin", {type:"trade", asset:"XXBT", time:time(2), amount:"1", fee:"0", balance:"1"}],
      ["paid", {type:"trade", asset:"ZEUR", time:time(2), amount:"-70", fee:"1", balance:"29"}],
      ["d", {type:"deposit", asset:"ZEUR", time:time(1), amount:"100", fee:"0", balance:"100"}],
    ],
    balances:new Map([["XXBT",{balance:0.5}],["ZEUR",{balance:29}]]),
    rates:async day => ({EUR:day.endsWith("01") ? 25 : 24}),
    market:asset => asset === "XXBT" ? {pair:"XXBTZEUR",quote:"EUR"} : null,
    candles:async () => ({XXBTZEUR:[bar(2,80),bar(3,90),bar(4,110),bar(5,999)],last:time(4)}),
  };
  return {db,options};
}
function time(day) { return Date.UTC(2026,0,day)/1000; }
function bar(day,close) { return [time(day),"1","2","1",String(close),"1","1",10]; }

test("replay uses native balances, actual fee currency, dated FX and no duplicate trade or current candle", async t => {
  const {db,options} = fixture(t);
  const a = await prepareKrakenHistory(db,options);
  assert.equal(a.report.status,"ready");
  assert.deepEqual(a.days.map(row => [row.cash,row.invested]),[[2500,0],[696,1920],[696,2160],[696,1320]]);
  commitKrakenSync(db,() => writeKrakenHistory(db,"wallet",a,options.today));
  assert.deepEqual(db.prepare("SELECT total_value_czk FROM snapshots ORDER BY recorded_at").all().map(row=>row.total_value_czk),
    [2500,2616,777,2016]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM asset_prices").get().n,3);
  assert.equal(db.prepare("SELECT total_value_czk FROM snapshots WHERE source='provider'").get().total_value_czk,777);
  for (const [id,entry] of options.incoming) {
    if(entry.type==="trade") db.prepare("INSERT INTO kraken_trade_ledger VALUES('wallet',?,?)").run(id,JSON.stringify(entry));
    else db.prepare("INSERT INTO transactions VALUES('wallet','kraken',?,?)").run("ledger:"+id,JSON.stringify(entry));
  }
  let requests=0;
  const b = await prepareKrakenHistory(db,{...options,completeScan:false,incoming:[options.incoming[0]],
    candles:async()=>{requests++;throw Error("unexpected request");}});
  assert.equal(requests,0);
  assert.deepEqual(b.days,a.days);
  writeKrakenHistory(db,"wallet",b,options.today);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM snapshots").get().n,4);
  const before=db.prepare("SELECT * FROM snapshots ORDER BY recorded_at").all();
  assert.throws(()=>commitKrakenSync(db,()=>{
    writeKrakenHistory(db,"wallet",{...b,days:[]},options.today);
    throw Error("rollback");
  }),/rollback/);
  assert.deepEqual(db.prepare("SELECT * FROM snapshots ORDER BY recorded_at").all(),before);
});

test("restricted queries, missing legs, orphan balances and invalid intermediate balances cannot certify history",async t=>{
  const {db,options}=fixture(t);
  for(const override of [
    {unrestricted:false},{spot:false},{incoming:options.incoming.slice(0,-1)},
    {balances:new Map([...options.balances,["ETH",{balance:2}]])},
    {incoming:[...options.incoming,options.incoming[0]]},
    {incoming:options.incoming.map(([id,e])=>[id,id==="coin"?{...e,balance:0.8}:e])},
  ]) {
    const data=await prepareKrakenHistory(db,{...options,...override});
    assert.notEqual(data.report.status,"ready");
    assert.equal(data.days.length,0);
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM snapshots").get().n,1);
});

test("missing closes leave isolated gaps, user prices take priority, current ticks never fill missing days",async t=>{
  const {db,options}=fixture(t);
  db.exec("INSERT INTO asset_prices VALUES ('btc','2026-01-02',5,'CZK',5,'CSV','yesterday')");
  const data=await prepareKrakenHistory(db,{...options,candles:async()=>({XXBTZEUR:[bar(2,90),bar(4,110),bar(5,1000)]})});
  assert.equal(data.report.missingDays,1);
  assert.deepEqual(data.days.map(d=>d.invested),[0,5,1320]);
  assert.equal(data.prices.length,1);
  assert.equal(committedKrakenCloses({wrong:[bar(2,90),bar(5,10)]},"XXBTZEUR",options.today).size,0);
  assert.equal(committedKrakenCloses({XXBTZEUR:[bar(2,90),bar(2,90),bar(5,10)]},"XXBTZEUR",options.today).size,0);
  assert.equal(committedKrakenCloses({XXBTZEUR:[bar(2,90)]},"XXBTZEUR",options.today).size,0);
  const noFx=await prepareKrakenHistory(db,{...options,rates:async()=>({})});
  assert.equal(noFx.days.length,0);
});

test("temporary FX failure can reuse only this day's fixing, with freshly reconciled balances",async t=>{
  const {db,options}=fixture(t);
  const a=await prepareKrakenHistory(db,options);
  writeKrakenHistory(db,"wallet",a,options.today);
  const limited=await prepareKrakenHistory(db,{...options,unrestricted:false});
  writeKrakenHistory(db,"wallet",limited,options.today);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM snapshots").get().n,4);
  const b=await prepareKrakenHistory(db,{...options,rates:async()=>{throw Error("offline");},
    incoming:options.incoming.map(([id,e])=>[id,id==="d"?{...e,amount:"101",balance:"101"}:
      id==="paid"?{...e,balance:"30"}:e]),
    balances:new Map([...options.balances,["ZEUR",{balance:30}]])});
  assert.equal(b.report.status,"ready");
  // The provider-only capture on Jan 3 contains no historical FX evidence.
  assert.deepEqual(b.days.map(day=>[day.date,day.cash]),[
    ["2026-01-01",2525],["2026-01-02",720],["2026-01-04",720],
  ]);
  assert.equal(b.report.missingDays,1);
});

test("last unit withdrawn retains the same-day price for review, never a phantom position or a NAV gap",async t=>{
  const {db,options}=fixture(t);
  const closed={...options,
    balances:new Map([["ZEUR",{balance:29}]]),
    incoming:options.incoming.map(([id,e])=>[id,id==="fee"?{...e,amount:"-0.9",balance:"0"}:e])};
  const priced=await prepareKrakenHistory(db,closed);
  assert.equal(priced.report.status,"ready");
  assert.equal(priced.prices.find(p=>p.date==="2026-01-04").czk,2640);
  assert.equal(priced.days.at(-1).invested,0);
  assert.equal(priced.days.at(-1).cash,696);
  const unpriced=await prepareKrakenHistory(db,{...closed,candles:async()=>({XXBTZEUR:[bar(2,80),bar(3,90),bar(5,999)]})});
  assert.equal(unpriced.prices.some(p=>p.date==="2026-01-04"),false);
  assert.equal(unpriced.report.missingDays,0);
  assert.deepEqual(unpriced.days.map(d=>[d.cash,d.invested]),priced.days.map(d=>[d.cash,d.invested]));
});
