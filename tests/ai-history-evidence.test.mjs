import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readHistoryEvidence} from "../lib/server/ai-history-data.ts";
import {buildHistoryAnalysis,HISTORY_ANALYSIS_SCHEMA,historyWindow} from "../lib/shared/ai-history-evidence.ts";
import {buildLocalQuestionHandoff,parseLocalAnalysis} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,requestsHistoryAnalysis} from "../lib/server/model-approval.ts";
const asOf="2026-12-03";
function fixture(){
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE accounts(id TEXT,type TEXT); CREATE TABLE snapshots(account_id TEXT,recorded_at TEXT,total_value_czk REAL,quality TEXT); INSERT INTO accounts VALUES ('a','brokerage'),('b','crypto'),('c','bank');");
 const add=db.prepare("INSERT INTO snapshots VALUES (?,?,?,?)");
 for(const [date,a,b] of [["2026-10-01",60,40],["2026-10-02",120,80],["2026-10-03",90,60],["2026-10-04",120,60]]){
   add.run("a",date,a,"verified");add.run("b",date,b,"verified");
 }
 for(const row of [["a","2026-11-01",9999,"verified"],["a","2026-11-02",9999,"verified"],["b","2026-11-02",9999,"partial"],["a","2026-11-03",9999,"reconstructed"],["b","2026-11-03",9999,"verified"],["a","2026-11-04",9999,"verified"],["a","2026-11-04T12:00:00Z",9999,"verified"],["b","2026-11-04",9999,"verified"],["a",asOf,9999,"verified"],["b",asOf,9999,"verified"],["c","2026-10-02",9999,"verified"],["a","2026-02-30",9999,"verified"],["b","2026-02-30",9999,"verified"]])add.run(...row);
 return db;
}
test("strict complete same-day snapshots exclude partial, reconstructed, duplicate and unrelated records",()=>{
 const db=fixture();try{
   const r=readHistoryEvidence(db,asOf);
   assert.deepEqual(parseLocalAnalysis(r,HISTORY_ANALYSIS_SCHEMA),r);
   assert.match(r.findings[0].detail,/4 z 365/);
   assert.match(r.findings[0].detail,/2026-10-02: 200,00 Kč/);
   assert.match(r.findings[1].detail,/25 %/);
   assert.match(r.findings[1].detail,/maximem: 10 %/);
   assert.ok(r.findings.every(f=>f.status==="attention"));
   assert.ok(!JSON.stringify(r).includes("9 999"));
   db.exec("INSERT INTO accounts VALUES ('new','brokerage')");
   assert.ok(readHistoryEvidence(db,asOf).findings.every(f=>f.status==="unavailable"));
 }finally{db.close();}
});
test("zero and missing are distinct; unordered or unsafe points fail closed",()=>{
 assert.deepEqual(historyWindow(asOf),{from:"2025-12-03",until:asOf});
 const zero=buildHistoryAnalysis(asOf,1,[{date:"2026-10-01",valueCzk:0},{date:"2026-10-02",valueCzk:0}]);
 assert.match(zero.findings[0].detail,/0,00 Kč/);
 assert.equal(zero.findings[1].status,"unavailable");
 const drop=buildHistoryAnalysis(asOf,1,[{date:"2026-10-01",valueCzk:100},{date:"2026-10-02",valueCzk:0}]);
 assert.match(drop.findings[1].detail,/100 %/);
 for(const rows of [[{date:"2026-10-01",valueCzk:Infinity}],[{date:asOf,valueCzk:1}],[{date:"2026-10-02",valueCzk:1},{date:"2026-10-01",valueCzk:2}]])assert.ok(buildHistoryAnalysis(asOf,1,rows).findings.every(f=>f.status==="unavailable"));
});
test("history is scoped and exact canonical approval rejects altered evidence",()=>{
 const db=fixture();try{
   const report=readHistoryEvidence(db,asOf),h=buildLocalQuestionHandoff(report,"history","2026-12-03T10:00:00Z","Jaký byl pokles?");
   const body={model:"local:1",confirmed:true,handoff:JSON.stringify(h,null,2)};
   assert.equal(requestsHistoryAnalysis(body),true);
   assert.deepEqual(approvedModelHandoff(body,"local:1",report),h);
   assert.equal(buildLocalQuestionHandoff(report,"portfolio",h.receivedAt),null);
   db.exec("UPDATE snapshots SET total_value_czk=200 WHERE account_id='a' AND recorded_at='2026-10-02'");
   assert.equal(approvedModelHandoff(body,"local:1",readHistoryEvidence(db,asOf)),null);
 }finally{db.close();}
});
