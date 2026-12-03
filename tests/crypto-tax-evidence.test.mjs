import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {buildCryptoEvidence,isSupportedFiatTrade} from "../lib/shared/crypto-tax-evidence.ts";
import {readCryptoEvidence} from "../lib/server/crypto-tax-evidence.ts";
const trade=(id,kind,date,quantity,nativeAmount,amountCzk,extra={})=>({id,accountId:"a",accountName:"Kraken",assetId:"btc",symbol:"BTC",kind,occurredAt:date+"T00:00:00.000Z",quantity,nativeAmount,amountCzk,provider:"kraken",currency:"EUR",category:null,flowScope:null,raw:JSON.stringify({pair:"XXBTZEUR",type:kind,vol:String(quantity),cost:String(Math.abs(nativeAmount)),time:Date.parse(date)/1000,margin:"0"}),...extra});
const buy=trade("b","buy","2023-01-01",0.3,-300,-7500);
const sell=trade("s","sell","2026-01-02",0.1,200,5000);
const build=rows=>buildCryptoEvidence(rows,2026,"2026-12-01");
test("strict fiat evidence reuses exact FIFO without securities anniversaries",()=>{
 assert.equal(isSupportedFiatTrade(buy),true);
 const r=build([buy,sell]);assert.equal(r.matchedCount,1);assert.ok(Math.abs(r.sales[0].matchedCostCzk-2500)<1e-10);assert.ok(Math.abs(r.sales[0].differenceCzk-2500)<1e-10);
 assert.equal(r.sales[0].matches[0].anniversary,"unknown");
});
test("transfers and rewards never count as sales and veto asset basis; ambiguous swaps veto whole account",()=>{
 const transfer={...buy,id:"t",kind:"transfer",occurredAt:"2026-01-01",quantity:-0.01,category:"wallet_transfer_out_owned",flowScope:"internal"};
 const r=build([buy,transfer,sell]);assert.equal(r.transferCount,1);assert.equal(r.saleCount,1);assert.equal(r.blockedCount,1);assert.equal(r.annual.netDifferenceCzk,null);
 const swap={...trade("swap","buy","2025-01-01",1,-1,null),assetId:"eth",symbol:"ETH",raw:null};
 assert.equal(build([buy,swap,sell]).blockedAccountCount,1);assert.equal(build([buy,swap,sell]).blockedCount,1);
 assert.equal(build([buy,{...transfer,kind:"interest"},sell]).otherCount,1);
 assert.equal(isSupportedFiatTrade({...sell,currency:"BTC"}),false);
 assert.equal(isSupportedFiatTrade({...sell,raw:sell.raw.replace('"margin":"0"','"margin":"2"')}),false);
});
test("SQL scopes crypto and unknown crypto-account events, excludes securities and future",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,asset_class TEXT);
 CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,amount_czk REAL,amount REAL,currency TEXT,category TEXT,flow_scope TEXT,provider TEXT,raw_json TEXT);
 INSERT INTO accounts VALUES ('a','Kraken','crypto'),('b','Broker','brokerage');INSERT INTO assets VALUES ('btc','BTC','crypto'),('stock','X','stock');`);
 const insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
 for(const e of [buy,sell,{...sell,id:"stock",assetId:"stock",accountId:"b"},{...sell,id:"future",occurredAt:"2026-12-02"}])insert.run(e.id,e.accountId,e.assetId,e.kind,e.occurredAt,e.quantity,e.amountCzk,e.nativeAmount,e.currency,e.category,e.flowScope,e.provider,e.raw);
 assert.equal(readCryptoEvidence(db,2026,"2026-12-01").matchedCount,1);
 insert.run("bad-time","a","btc","buy","9999-99-99",1,-1,-1,"EUR",null,null,"kraken",null);
 insert.run("bad-transfer","a","btc","transfer",null,1,null,1,"BTC",null,null,"kraken",null);
 const undated=readCryptoEvidence(db,2026,"2026-12-01");
 assert.equal(undated.unassignedDateCount,2);assert.equal(undated.blockedCount,1);assert.equal(undated.transferCount,0);
 db.exec("DELETE FROM transactions WHERE id IN ('bad-time','bad-transfer')");
 insert.run("unknown","a",null,"adjustment","2026-01-01",1,null,1,"BTC",null,null,"kraken",null);
 assert.equal(readCryptoEvidence(db,2026,"2026-12-01").blockedCount,1);
});

test("undated crypto trades retain account veto, exclude undated sale and movement totals, count once",()=>{
 const undated={...sell,id:"bad-sell",occurredAt:"9999-99-99"};
 const transfer={...buy,id:"bad-transfer",kind:"transfer",occurredAt:"2026-02-30"};
 const r=build([buy,sell,undated,transfer]);
 assert.equal(r.unassignedDateCount,2);assert.equal(r.unassignedSaleCount,1);
 assert.equal(r.saleCount,1);assert.equal(r.transferCount,0);assert.equal(r.otherCount,0);
 assert.equal(r.blockedAccountCount,1);assert.equal(r.blockedCount,1);
 assert.equal(r.unsupportedTradeCount,0);assert.equal(r.annual.netDifferenceCzk,null);
});
