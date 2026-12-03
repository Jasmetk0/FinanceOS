import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readSelectedTradeEvidence} from "../lib/server/ai-trade-data.ts";
import {TRADE_ANALYSIS_SCHEMA} from "../lib/shared/ai-trade-evidence.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestedTradeAnalysis} from "../lib/server/model-approval.ts";
function fixture(){
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE assets(id TEXT,symbol TEXT); CREATE TABLE accounts(id TEXT,type TEXT); CREATE TABLE transactions(asset_id TEXT,account_id TEXT,kind TEXT,occurred_at TEXT,amount_czk REAL,quantity REAL,raw_json TEXT,note TEXT); INSERT INTO assets VALUES ('a','TEST'),('b','OTHER'); INSERT INTO accounts VALUES ('x','brokerage'),('y','bank');");
 const add=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?)");
 for(const row of [
 ["a","x","buy","2026-01-01",-100,2,null],["a","x","buy","2026-07-01",-200,3,null],["a","x","buy","2026-07-02",100,null,null],
 ["a","x","sell","2026-08-01",150,-1,null],["a","x","sell","2026-08-02",null,2,null],
 ["a","x","buy","2026-08-03",-999,10,'{"enrichmentOnly":true}'],["a","x","buy","2026-12-01",-999,10,null],["a","x","buy","2025-11-30",-999,10,null],
 ["a","x","buy","2026-02-30",-999,10,null],["b","x","buy","2026-08-01",-999,10,null],["a","y","buy","2026-08-01",-999,10,null],
 ["a","x","deposit","2026-08-01",999,null,null]
 ])add.run(...row,"PRIVATE_NOTE");
 return db;
}
test("selected trade amounts and absolute quantities are scoped and coverage-aware",()=>{
 const db=fixture();try{
   const r=readSelectedTradeEvidence(db,"TEST","2026-12");
   assert.deepEqual(parseLocalAnalysis(r,TRADE_ANALYSIS_SCHEMA),r);
   assert.match(r.findings[0].detail,/2025-12 až 2026-05: 1 záznamů; známý objem 100,00 Kč/);
   assert.match(r.findings[0].detail,/2026-06 až 2026-11: 2 záznamů; známý objem 200,00 Kč \(1\/2\); známé absolutní množství 3 \(1\/2\)/);
   assert.match(r.findings[1].detail,/150,00 Kč \(1\/2\); známé absolutní množství 3 \(2\/2\)/);
   assert.ok(r.findings.every(f=>f.status==="attention"));
   assert.ok(!JSON.stringify(r).includes("999")&&!JSON.stringify(r).includes("PRIVATE_NOTE"));
 }finally{db.close();}
});
test("missing and ambiguous tickers withhold values, and invalid input fails closed",()=>{
 const db=fixture();try{
   assert.ok(readSelectedTradeEvidence(db,"ABSENT","2026-12").findings.every(f=>f.status==="unavailable"));
   db.exec("INSERT INTO assets VALUES ('c','test')");
   const r=readSelectedTradeEvidence(db,"TEST","2026-12");
   assert.ok(r.findings.every(f=>f.status==="unavailable"));
   assert.ok(!JSON.stringify(r).includes("200,00"));
   assert.throws(()=>readSelectedTradeEvidence(db,"T%","2026-12"));
 }finally{db.close();}
});
test("trade scope binds ticker and exact report; position and history are excluded",()=>{
 const db=fixture();try{
   const r=readSelectedTradeEvidence(db,"TEST","2026-12"),date="2026-12-03T10:00:00Z";
   const h=buildLocalQuestionHandoff(r,"trades",date,"Obchody?",undefined,undefined,undefined,"TEST");
   assert.equal(h.positionSymbol,"TEST");assert.equal(h.reportSchema,TRADE_ANALYSIS_SCHEMA);
   assert.equal(buildLocalQuestionHandoff(r,"position",date,"Obchody?",undefined,undefined,undefined,"TEST"),null);
   assert.equal(buildLocalQuestionHandoff(r,"trades",date,"Obchody?",undefined,undefined,undefined,"OTHER"),null);
   assert.equal(buildLocalQuestionHandoff(r,"trades",date,"Obchody?",[{question:"Jiný ticker?",summary:"Jiné údaje"}],undefined,undefined,"TEST"),null);
   const body={model:"local:1",confirmed:true,handoff:JSON.stringify(h,null,2)};
   assert.deepEqual(approvedModelHandoff(body,"local:1",r),h);
   const bad={...body,handoff:JSON.stringify({...h,positionSymbol:"bad"},null,2)};
   assert.deepEqual(requestedTradeAnalysis(bad),{requested:true,symbol:null});
   assert.equal(approvedModelHandoff(bad,"local:1",r),null);
 }finally{db.close();}
});
