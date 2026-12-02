import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {inspectTradeCash,summarizeTradeCash} from "../lib/shared/trading212-cash-audit.ts";
import {readTrading212CashAudit,countUnresolvedTradeCash} from "../lib/server/trading212-cash-audit.ts";
const raw=(walletImpact={netValue:105,currency:"CZK"})=>JSON.stringify({order:{side:"BUY",currency:"CZK",filledValue:300,instrument:{currency:"USD"}},fill:{type:"TRADE",quantity:2,price:50,walletImpact}});
const row=(extra={})=>({id:"a",date:"2026-01-01",symbol:"X",kind:"buy",category:null,amount:-105,currency:"CZK",amountCzk:-105,raw:raw(),...extra});
test("wallet, whole order and fill notional remain independent; zero explicit, no FX inference",()=>{
 const d=inspectTradeCash(row());assert.equal(d.status,"wallet_match");assert.deepEqual(d.walletValue,{amount:105,currency:"CZK"});assert.deepEqual(d.gross,{amount:100,currency:"USD"});assert.deepEqual(d.orderAmount,{amount:300,currency:"CZK"});
 assert.equal(inspectTradeCash(row({amount:-300})).status,"wallet_conflict");
 assert.equal(inspectTradeCash(row({currency:"USD"})).status,"wallet_conflict");
 assert.equal(inspectTradeCash(row({raw:raw({netValue:105})})).status,"order_value_only");
 assert.equal(inspectTradeCash(row({raw:raw({netValue:0,currency:"CZK"}),amount:0})).status,"wallet_match");
 assert.equal(inspectTradeCash(row({raw:null})).status,"unresolved");
 assert.equal(inspectTradeCash(row({category:"trading212_order_review"})).status,"nontrade");
});
test("counts all records before cap and does not leak raw payload",()=>{
 const result=summarizeTradeCash(Array.from({length:105},(_,i)=>row({id:String(i),raw:i===0?'{"private_marker":"SECRET"}':raw()})));
 assert.equal(result.count,105);assert.equal(result.counts.wallet_match,104);assert.equal(result.counts.unresolved,1);assert.equal(result.details.length,100);assert.ok(!JSON.stringify(result).includes("SECRET"));
});
test("SQLite scopes account and year, flags prior missing cash and ignores future rows",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT);CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,provider TEXT,external_id TEXT,occurred_at TEXT,kind TEXT,category TEXT,amount REAL,currency TEXT,amount_czk REAL,raw_json TEXT,asset_id TEXT);INSERT INTO assets VALUES ('x','X');`);
 const insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,'buy',NULL,-105,'CZK',?,?, 'x')");
 insert.run("1","a","trading212","order:1","2026-01-01",-105,raw());insert.run("2","a","trading212","order:2","2025-01-01",null,null);insert.run("3","a","trading212","order:3","2026-12-02",null,null);insert.run("4","b","trading212","order:4","2026-01-01",null,null);insert.run("5","a","manual","order:5","2026-01-01",null,null);
 const result=readTrading212CashAudit(db,2026,"2026-12-01");assert.equal(result.count,2);assert.equal(result.counts.wallet_match,1);assert.equal(countUnresolvedTradeCash(db,"a","2026-12-01"),1);
});
