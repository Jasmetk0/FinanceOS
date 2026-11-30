import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readPurchaseBudgetData} from "../lib/server/purchase-budget-data.ts";
import {evaluateBudgets,normalizeBudgets} from "../lib/shared/position-budgets.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT,symbol TEXT,name TEXT,provider TEXT);
 CREATE TABLE holdings(asset_id TEXT,market_value_czk REAL);
 CREATE TABLE transactions(asset_id TEXT,kind TEXT,amount_czk REAL);
 INSERT INTO assets VALUES ('a','SAME','A','trading212'),('b','SAME','B','kraken'),('c','C','C','kraken');
 INSERT INTO holdings VALUES ('a',800),('a',200),('b',900);
 INSERT INTO transactions VALUES ('a','buy',-300),('a','buy',-200),('a','sell',400),('a','buy',NULL),('a','buy',0),('a','buy',5),('b','buy',-700),('c','buy',-100),(NULL,'buy',-20);`);
 return db;
}
test("gross purchases use recorded negative CZK only, never subtract sells or merge tickers",t=>{
 const d=readPurchaseBudgetData(fixture(t));
 assert.equal(d.unassignedBuyCount,1);
 const a=d.positions.find(p=>p.assetId==="a");
 assert.deepEqual([a.buyCount,a.knownBuyCzk,a.unpricedBuyCount,a.marketCzk],[5,500,3,1000]);
 assert.equal(d.positions.find(p=>p.assetId==="b").knownBuyCzk,700);
 assert.equal(d.positions.find(p=>p.assetId==="c").marketCzk,null);
});
test("market and purchase limits are independent and below-cap is only recorded evidence",t=>{
 const d=readPurchaseBudgetData(fixture(t));
 const checks=evaluateBudgets(d,[{assetId:"a",label:"A",kind:"purchases",capCzk:600},{assetId:"a",label:"A",kind:"market",capCzk:600},{assetId:"c",label:"C",kind:"market",capCzk:100},{assetId:"missing",label:"M",kind:"purchases",capCzk:100}]);
 assert.deepEqual(checks.map(c=>[c.status,c.value,c.remainingRecordedCzk]),[["recorded_within",500,100],["over",1000,0],["unknown",null,null],["unknown",null,null]]);
});
test("no priced purchases are unknown, not zero",()=>{
 const d={positions:[{assetId:"a",buyCount:2,unpricedBuyCount:2,knownBuyCzk:0,marketCzk:50}],unassignedBuyCount:0};
 assert.equal(evaluateBudgets(d,[{assetId:"a",label:"A",kind:"purchases",capCzk:100}])[0].value,null);
});
test("budget normalization permits both kinds per exact instrument and rejects invalid caps",()=>{
 const l={assetId:"a",label:"A",kind:"purchases",capCzk:25000};
 assert.deepEqual(normalizeBudgets([l,{...l,capCzk:0},{...l,kind:"market"},{...l,capCzk:NaN},{...l,kind:"other"}]),[l,{...l,kind:"market"}]);
});
