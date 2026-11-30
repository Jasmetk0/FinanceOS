import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {evaluateSectorLimits,normalizeSectorLimits} from "../lib/xray/sector-limits.ts";
import {validateInvestmentPlanSnapshot} from "../lib/shared/investment-plan-snapshot.ts";
import {writeInvestmentPlanBackup,readInvestmentPlanBackup} from "../lib/server/investment-plan-backup.ts";
const limit=(maxWeightPct,sector="Information Technology")=>({sector,label:sector,maxWeightPct});
const report={denominatorCzk:1000,classifiedCzk:600,unclassifiedCzk:400,modelProxyUnclassifiedCzk:200,sectors:[{sector:"Information Technology",totalCzk:300},{sector:"Financials",totalCzk:300}]};
test("sector limits retain full NAV and do not double count proxy within unknown",()=>{
 const d=evaluateSectorLimits(report,[limit(20),limit(50),limit(70),limit(20,"Energy")]);
 assert.equal(d.unknownPct,40);
 assert.deepEqual(d.checks.map(r=>[r.knownPct,r.possiblePct,r.status]),[[30,70,"over-recorded"],[30,70,"uncertain"],[30,70,"within-snapshot"],[0,40,"uncertain"]]);
});
test("empty or inconsistent sector evidence fails closed",()=>{
 assert.equal(evaluateSectorLimits({denominatorCzk:0,classifiedCzk:0,unclassifiedCzk:0,sectors:[]},[limit(5)]).checks[0].status,"unavailable");
 assert.throws(()=>evaluateSectorLimits({...report,unclassifiedCzk:0},[limit(5)]));
 assert.throws(()=>evaluateSectorLimits({...report,sectors:[report.sectors[0],report.sectors[0]]},[limit(5)]));
});
test("sector normalization accepts only explicit canonical labels",()=>{
 assert.deepEqual(normalizeSectorLimits([limit(5),limit(10),limit(200,"Energy"),limit(5,"Technology")]),[limit(10)]);
});
const legacy={version:1,dca:[],weights:[],budgets:[]};
const newSnapshot={...legacy,lookthrough:[{key:"stock|isin:US5949181045",label:"MSFT",maxWeightPct:5}],sectors:[limit(30)]};
test("old snapshots remain canonical; optional fields are validated and nonempty fields retained",()=>{
 assert.deepEqual(validateInvestmentPlanSnapshot(legacy),legacy);
 assert.deepEqual(validateInvestmentPlanSnapshot({...legacy,lookthrough:[],sectors:[]}),legacy);
 assert.deepEqual(validateInvestmentPlanSnapshot(newSnapshot),newSnapshot);
 assert.throws(()=>validateInvestmentPlanSnapshot({...legacy,lookthrough:null}));
 assert.throws(()=>validateInvestmentPlanSnapshot({...legacy,sectors:[limit(200)]}));
 assert.throws(()=>validateInvestmentPlanSnapshot({...newSnapshot,sectors:[limit(30),limit(30)]}));
});
test("both additional rule types survive SQLite round trip and revision checking",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE plan_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
 const old=writeInvestmentPlanBackup(db,legacy,null);
 const next=writeInvestmentPlanBackup(db,newSnapshot,old.revision);
 assert.deepEqual(readInvestmentPlanBackup(db),next);
 assert.deepEqual(next.snapshot,newSnapshot);
 assert.throws(()=>writeInvestmentPlanBackup(db,legacy,old.revision));
});
