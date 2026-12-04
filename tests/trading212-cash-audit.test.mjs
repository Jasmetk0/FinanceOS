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

test("streamed audit retains stable exact top 100 and counts every status",()=>{
 const rows=Array.from({length:2049},(_,i)=>row({
  id:i%7===0?"equal":String((i*97)%2049),
  date:"2026-01-"+String(1+(i*13)%28).padStart(2,"0"),
  amount:i%3===0?-104:-105,
  amountCzk:i%17===0?null:-105,
  category:i%19===0?"trading212_order_review":null,
  raw:i%11===0?null:raw(),
  symbol:"X"+i,
 }));
 const all=rows.map(inspectTradeCash);
 const counts={wallet_match:0,wallet_conflict:0,order_value_only:0,trade_value_only:0,unresolved:0,nontrade:0};
 for(const d of all)counts[d.status]++;
 const expected={count:rows.length,counts,missingCzk:all.filter(d=>d.missingCzk).length,truncated:true,
  details:all.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,100)};
 assert.deepEqual(summarizeTradeCash((function*(){yield* rows;})()),expected);
 assert.equal(summarizeTradeCash([]).truncated,false);
 assert.equal(summarizeTradeCash(rows.slice(0,100)).truncated,false);
 assert.equal(summarizeTradeCash(rows.slice(0,101)).truncated,true);
 // Deliberate equal keys straddling the cutoff.
 const equal=Array.from({length:150},(_,i)=>row({id:"same",symbol:String(i)}));
 assert.deepEqual(summarizeTradeCash(equal).details.map(d=>d.symbol),equal.slice(0,100).map(d=>d.symbol));
});
test("audit and account unresolved count use one cursor each, preserve scope and do not write",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT); CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,provider TEXT,external_id TEXT,occurred_at TEXT,kind TEXT,category TEXT,amount REAL,currency TEXT,amount_czk REAL,raw_json TEXT,asset_id TEXT); INSERT INTO assets VALUES ('x','X');");
 const add=db.prepare("INSERT INTO transactions VALUES (?,?,'trading212',?,?,'buy',NULL,-105,'CZK',?,?,'x')");
 for(let i=0;i<120;i++)add.run(String(i),i%2===0?"a":"b","order:"+i,"2026-01-01",i%3===0?null:-105,raw());
 add.run("old","a","order:old","2025-01-01",null,null);
 add.run("future","a","order:future","2026-12-02",null,null);
 add.run("excluded","a","fixture:excluded","2026-01-01",null,null);
 let calls=0;
 const streamed={prepare(sql){calls++;return {iterate(...args){return db.prepare(sql).iterate(...args);},all(){throw Error("Unexpected materialization");}};}};
 const audit=readTrading212CashAudit(streamed,2026,"2026-12-01");
 assert.equal(audit.count,120);assert.equal(audit.details.length,100);assert.equal(audit.missingCzk,40);
 assert.equal(countUnresolvedTradeCash(streamed,"a","2026-12-01"),21);
 assert.equal(calls,2);assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,123);
});
