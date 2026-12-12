import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {completedCashCheck,nextCashCheck} from "../lib/server/trading212-cash-recovery.ts";
import {repairTrading212CurrencyConversions} from "../lib/server/trading212-currency-conversions.ts";

function fixture(t) {
  const db=new DatabaseSync(":memory:"); t.after(()=>db.close());
  db.exec(`
    CREATE TABLE accounts(id TEXT PRIMARY KEY,provider TEXT,type TEXT,raw_json TEXT,unclassified_value REAL,
      unclassified_value_czk REAL, cash_value REAL, cash_value_czk REAL, reconciliation_status TEXT, reconciliation_difference REAL);
    CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,provider TEXT,external_id TEXT,kind TEXT,
      occurred_at TEXT,currency TEXT,amount REAL,amount_czk REAL,flow_scope TEXT,category TEXT,
      source_label TEXT,counterparty_ref TEXT,raw_json TEXT);
  `);
  const add=(id,date,amount,account="a")=>db.prepare(`
    INSERT INTO transactions VALUES(?,?,'trading212',?,?,?,'CZK',?,?,?,?,NULL,NULL,'{}')
  `).run(id,account,"cash:"+id,amount>0?"deposit":"withdrawal",date,amount,amount,
    amount>0?"unclassified":"external",amount>0?"cash_in_unclassified":"cash_out_external");
  return {db,add};
}
test("gaps are retried by value and month with UTC overlap, without skipping the backfill or other accounts",t=>{
  const {db,add}=fixture(t);
  const now="2026-03-19T13:00:00.000Z", floor="2015-01-01T00:00:00.000Z";
  add("old","2025-12-30T12:00:00Z",1);
  add("a","2026-02-02T00:05:00Z",60);
  add("b","2026-02-23T12:00:00Z",55);
  add("new","2026-03-04T13:00:00Z",100);
  add("other","2024-01-01T00:00:00Z",5000,"b");
  add("future","2031-01-01T00:00:00Z",9999);
  let state=null;
  const next=()=>nextCashCheck(db,"a",now,floor,state);
  assert.equal(nextCashCheck(db,"a",now,now,state),null);
  const first=next();
  assert.deepEqual(first,{timeFrom:"2026-01-31T00:00:00.000Z",timeTo:"2026-03-02T00:00:00.000Z"});
  assert.deepEqual(next(),first);
  state=completedCashCheck(state,first,now);
  assert.equal(next().timeTo,now);
  state=completedCashCheck(state,next(),now);
  assert.equal(next().timeFrom,"2025-11-30T00:00:00.000Z");
  state=completedCashCheck(state,next(),now);
  assert.equal(next(),null);
  assert.deepEqual(nextCashCheck(db,"a","2026-03-26T13:00:00.000Z",floor,state),first);
  add("later","2026-03-19T13:30:00Z",5);
  assert.equal(nextCashCheck(db,"a","2026-03-19T14:00:00.000Z",floor,state).timeTo,"2026-03-19T14:00:00.000Z");
});
test("three matching cashback days cannot turn unrelated ambiguous receipts into deposits",t=>{
  const {db,add}=fixture(t);
  const code=readFileSync(new URL("../lib/server/db.ts",import.meta.url),"utf8");
  const ast=ts.createSourceFile("db.ts",code,ts.ScriptTarget.Latest,true);
  const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==="repairTrading212CashSemantics");
  const js=ts.transpileModule(fn.getText(ast).replace(/^export /,""),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const repair=new Function("repairTrading212CurrencyConversions",js+";return repairTrading212CashSemantics")(repairTrading212CurrencyConversions);
  for(const n of [1,2,3,4]){
    add("out"+n,"2025-01-0"+n+"T12:30:00Z",-100);
    add("in"+n,"2025-01-0"+(n+1)+"T01:15:00Z",n===4?1:1.5);
  }
  add("coincidence","2025-01-05T01:15:01Z",0.5);
  add("unknown","2025-01-05T16:10:00Z",200);
  repair(db);repair(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM transactions WHERE category='card_cashback'").get().n,3);
  assert.deepEqual(db.prepare("SELECT id FROM transactions WHERE flow_scope='unclassified' ORDER BY id").all().map(x=>x.id),["coincidence","in4","unknown"]);
});
