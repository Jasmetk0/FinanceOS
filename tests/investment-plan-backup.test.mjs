import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {validateInvestmentPlanSnapshot} from "../lib/shared/investment-plan-snapshot.ts";
import {readInvestmentPlanBackup,writeInvestmentPlanBackup,PlanBackupConflict,INVESTMENT_PLAN_BACKUP_KEY} from "../lib/server/investment-plan-backup.ts";
const sample={version:1,dca:[{assetId:"a",label:"A",start:"2027-01-01",frequency:"daily",amountCzk:260}],weights:[{assetId:"a",label:"A",maxWeightPct:5}],budgets:[{assetId:"a",label:"A",kind:"purchases",capCzk:25000}]};
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE plan_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL); INSERT INTO plan_settings VALUES ('monthly_contribution_czk','8000','old')");
 return db;
}
test("database round trip keeps all three kinds and unrelated settings",t=>{
 const db=fixture(t);
 assert.deepEqual(readInvestmentPlanBackup(db),{revision:null,updatedAt:null,snapshot:null});
 const saved=writeInvestmentPlanBackup(db,sample,null);
 assert.deepEqual(saved.snapshot,sample);
 assert.deepEqual(readInvestmentPlanBackup(db),saved);
 assert.equal(db.prepare("SELECT value FROM plan_settings WHERE key='monthly_contribution_czk'").get().value,"8000");
});
test("stale revision cannot overwrite a saved snapshot, including after restore",t=>{
 const db=fixture(t);
 const saved=writeInvestmentPlanBackup(db,sample,null);
 assert.throws(()=>writeInvestmentPlanBackup(db,{...sample,dca:[]},null),PlanBackupConflict);
 const next=writeInvestmentPlanBackup(db,{...sample,dca:[]},saved.revision);
 assert.notEqual(next.revision,saved.revision);
 assert.throws(()=>writeInvestmentPlanBackup(db,sample,saved.revision),PlanBackupConflict);
 assert.deepEqual(readInvestmentPlanBackup(db),next);
});
test("invalid or duplicate input never overwrites existing data",t=>{
 const db=fixture(t),saved=writeInvestmentPlanBackup(db,sample,null);
 for(const invalid of [{...sample,version:2},{...sample,dca:[...sample.dca,...sample.dca]},{...sample,weights:[{...sample.weights[0],maxWeightPct:101}]},{...sample,budgets:null}]){
  assert.throws(()=>validateInvestmentPlanSnapshot(invalid));
  assert.throws(()=>writeInvestmentPlanBackup(db,invalid,saved.revision));
 }
 assert.deepEqual(readInvestmentPlanBackup(db),saved);
});
test("nested rollback preserves old snapshot and damaged data is not treated as empty",t=>{
 const db=fixture(t),saved=writeInvestmentPlanBackup(db,sample,null);
 db.exec("BEGIN");
 writeInvestmentPlanBackup(db,{...sample,dca:[]},saved.revision);
 db.exec("ROLLBACK");
 assert.deepEqual(readInvestmentPlanBackup(db),saved);
 db.prepare("UPDATE plan_settings SET value='bad' WHERE key=?").run(INVESTMENT_PLAN_BACKUP_KEY);
 assert.throws(()=>readInvestmentPlanBackup(db));
 assert.throws(()=>writeInvestmentPlanBackup(db,sample,null));
});
test("full backup export and restore retain the plan_settings key without a separate schema",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 assert.ok(read("lib/server/export.ts").includes("SELECT * FROM plan_settings ORDER BY key ASC"));
 assert.ok(read("lib/server/restore.ts").includes("for (const row of planSettings)"));
 assert.ok(read("lib/server/restore.ts").includes("INSERT INTO plan_settings(key, value, updated_at)"));
});

test("optional life goals round-trip through database without changing legacy empty shapes",t=>{
 const db=fixture(t);
 const old=writeInvestmentPlanBackup(db,sample,null);
 const savingsGoals={version:1,records:[{id:"home",name:"Home",deadline:"2030-01-01",targetCzk:100000,reservedCzk:10000,monthlyCzk:1000}]};
 const next=writeInvestmentPlanBackup(db,{...sample,savingsGoals},old.revision);
 assert.deepEqual(readInvestmentPlanBackup(db).snapshot,{...sample,savingsGoals});
 assert.deepEqual(validateInvestmentPlanSnapshot({...sample,savingsGoals:{version:1,records:[]}}),sample);
 for(const invalid of [null,{version:2,records:[]},{version:1,records:[...savingsGoals.records,...savingsGoals.records]}]){
   assert.throws(()=>writeInvestmentPlanBackup(db,{...sample,savingsGoals:invalid},next.revision));
   assert.deepEqual(readInvestmentPlanBackup(db),next);
 }
 assert.deepEqual(writeInvestmentPlanBackup(db,sample,next.revision).snapshot,sample);
});
