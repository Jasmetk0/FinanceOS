import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readPositionEvidence} from "../lib/server/ai-position-data.ts";
import {parsePositionSymbol,POSITION_ANALYSIS_SCHEMA} from "../lib/shared/ai-position-evidence.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestedPositionAnalysis} from "../lib/server/model-approval.ts";
import {chatExcerpts} from "../lib/shared/ai-chat-session.ts";
function fixture(){
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE assets(id TEXT,symbol TEXT,name TEXT); CREATE TABLE accounts(id TEXT,type TEXT); CREATE TABLE holdings(asset_id TEXT,account_id TEXT,quantity REAL,market_value_czk REAL,unrealized_pnl_czk REAL); INSERT INTO assets VALUES ('a','TEST','PRIVATE_NAME'),('b','OTHER','PRIVATE_OTHER'); INSERT INTO accounts VALUES ('x','brokerage'),('y','brokerage'),('z','bank'); INSERT INTO holdings VALUES ('a','x',2,1000,100),('a','y',3,1500,NULL),('a','z',1,9999,9999),('b','x',1,9000,500);");
 db.exec("ALTER TABLE accounts ADD COLUMN provider TEXT NOT NULL DEFAULT 'manual'; ALTER TABLE holdings ADD COLUMN current_price REAL; ALTER TABLE holdings ADD COLUMN raw_json TEXT;");
 return db;
}
test("exact symbol only, same identity aggregates, partial PnL and no private labels",()=>{
 const db=fixture();try{
   const report=readPositionEvidence(db,"TEST");
   assert.deepEqual(parseLocalAnalysis(report,POSITION_ANALYSIS_SCHEMA),report);
   assert.match(report.findings[0].detail,/2\s500,00 Kč/);
   assert.match(report.findings[0].detail,/množství: 5/);
   assert.equal(report.findings[1].status,"attention");
   assert.match(report.findings[1].detail,/100,00 Kč/);
   assert.ok(!JSON.stringify(report).includes("PRIVATE_"));
   assert.ok(!JSON.stringify(report).includes("9 000"));
   assert.equal(readPositionEvidence(db,"TES").findings[0].status,"unavailable");
   db.exec("INSERT INTO assets VALUES ('c','test','OTHER_IDENTITY'); INSERT INTO holdings(asset_id,account_id,quantity,market_value_czk,unrealized_pnl_czk) VALUES ('c','x',1,2,0)");
   const ambiguous=readPositionEvidence(db,"TEST");
   assert.ok(ambiguous.findings.every(f=>f.status==="unavailable"));
   assert.match(ambiguous.findings[0].detail,/více evidovaným identitám/);
 }finally{db.close();}
});
test("invalid ticker, missing vs zero, no guessed fuzzy matching",()=>{
 for(const x of [""," test","test","A%","X' OR 1=1","X".repeat(33),null])assert.equal(parsePositionSymbol(x),null);
 const db=fixture();try{
   db.exec("UPDATE holdings SET unrealized_pnl_czk=0 WHERE asset_id='a'");
   assert.equal(readPositionEvidence(db,"TEST").findings[1].status,"observed");
   assert.match(readPositionEvidence(db,"TEST").findings[1].detail,/0,00 Kč/);
   assert.equal(readPositionEvidence(db,"UNKNOWN").findings[1].status,"unavailable");
   assert.throws(()=>readPositionEvidence(db,"A%"));
 }finally{db.close();}
});
test("exact symbol is consent-bound; no cross-topic or cross-symbol history",()=>{
 const db=fixture();try{
   const report=readPositionEvidence(db,"TEST"),date="2026-12-03T10:00:00Z";
   const handoff=buildLocalQuestionHandoff(report,"position",date,"Jaká je hodnota?",undefined,undefined,undefined,"TEST");
   assert.equal(handoff.positionSymbol,"TEST");
   assert.equal(buildLocalQuestionHandoff(report,"position",date,"Otázka",undefined,undefined,undefined,"OTHER"),null);
   assert.equal(buildLocalQuestionHandoff(report,"position",date,"Otázka",[{question:"Jiný ticker?",summary:"Jiná hodnota"}],undefined,undefined,"TEST"),null);
   const body={model:"local:1",confirmed:true,handoff:JSON.stringify(handoff,null,2)};
   assert.deepEqual(approvedModelHandoff(body,"local:1",report),handoff);
   assert.deepEqual(requestedPositionAnalysis(body),{requested:true,symbol:"TEST"});
   const bad={...body,handoff:JSON.stringify({...handoff,positionSymbol:"bad"},null,2)};
   assert.deepEqual(requestedPositionAnalysis(bad),{requested:true,symbol:null});
   assert.equal(approvedModelHandoff(bad,"local:1",report),null);
   assert.deepEqual(chatExcerpts({id:"chat-1",turns:[{topic:"position",question:"TEST?",summary:"100 Kč"}]},"position"),[]);
 }finally{db.close();}
});

test("unpriced Phantom holdings retain quantity without presenting stored zeros or PnL as complete evidence",()=>{
 const db=fixture();try{
   db.exec("UPDATE accounts SET provider='phantom' WHERE id='x'; UPDATE holdings SET market_value_czk=0,unrealized_pnl_czk=0,raw_json='{\"pricing\":\"unpriced\"}' WHERE asset_id='a' AND account_id='x'");
   const report=readPositionEvidence(db,"TEST");
   assert.equal(report.findings[0].status,"attention");
   assert.match(report.findings[0].detail,/hodnota: nedoložena/);
   assert.match(report.findings[0].detail,/množství: 5/);
   assert.equal(report.findings[1].status,"unavailable");
   assert.ok(!report.findings[0].detail.includes("0,00 Kč"));
 }finally{db.close();}
});
test("Phantom quote evidence is scoped to the selected holding and distinguishes known zero",()=>{
 const db=fixture();try{
   db.exec("UPDATE accounts SET provider='phantom' WHERE id='x'; UPDATE holdings SET current_price=10,raw_json='{\"native\":true}' WHERE asset_id='a' AND account_id='x'");
   assert.equal(readPositionEvidence(db,"TEST").findings[0].status,"observed");
   db.exec("UPDATE holdings SET current_price=0,market_value_czk=0,unrealized_pnl_czk=0,raw_json='{\"pricing\":\"current-usd\"}' WHERE asset_id='a' AND account_id='x'; DELETE FROM holdings WHERE asset_id='a' AND account_id='y'");
   const zero=readPositionEvidence(db,"TEST");
   assert.equal(zero.findings[0].status,"observed");
   assert.match(zero.findings[0].detail,/hodnota: 0,00 Kč/);
   assert.equal(zero.findings[1].status,"observed");
   assert.match(zero.findings[1].detail,/0,00 Kč/);
 }finally{db.close();}
});
test("missing or contradictory Phantom pricing evidence fails closed without excluding ordinary broker values",()=>{
 const db=fixture();try{
   db.exec("UPDATE accounts SET provider='phantom' WHERE id='x'");
   const update=db.prepare("UPDATE holdings SET current_price=?,raw_json=? WHERE asset_id='a' AND account_id='x'");
   for(const [price,raw] of [[null,'{"native":true}'],[10,null],[10,"broken"],[10,"[]"],[10,"{}"],[10,'{"pricing":"unpriced","native":true}'],[-1,'{"native":true}'],[Infinity,'{"native":true}']]){
     update.run(price,raw);
     assert.equal(readPositionEvidence(db,"TEST").findings[0].status,"attention",JSON.stringify([price,raw]));
   }
   db.exec("UPDATE accounts SET provider='trading212' WHERE id='x'");
   assert.equal(readPositionEvidence(db,"TEST").findings[0].status,"observed");
 }finally{db.close();}
});
