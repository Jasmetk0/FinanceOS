import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createUpgradeCheckpoint} from "../scripts/upgrade-checkpoint.mjs";
import {readCashReconciliationEvidence,inspectCashReconciliation} from "../scripts/inspect-trading212-statement.mjs";

function seed(db){
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,provider TEXT,type TEXT,currency TEXT,name TEXT); CREATE TABLE assets(id TEXT); CREATE TABLE holdings(id TEXT); CREATE TABLE snapshots(id TEXT); CREATE TABLE connections(value TEXT); CREATE TABLE transactions(id TEXT PRIMARY KEY,provider TEXT,account_id TEXT,kind TEXT,occurred_at TEXT,currency TEXT,amount REAL,amount_czk REAL,flow_scope TEXT,raw_json TEXT); CREATE TABLE provider_sync_state(provider TEXT,key TEXT,value TEXT); INSERT INTO accounts VALUES ('PRIVATE_ACCOUNT_A','trading212','brokerage','CZK','PRIVATE_NAME_A'),('PRIVATE_ACCOUNT_B','trading212','brokerage','EUR','PRIVATE_NAME_B'),('PRIVATE_OTHER','manual','cash','CZK','PRIVATE_NAME_OTHER'); INSERT INTO connections VALUES ('PRIVATE_KEY');");
 const add=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?,'PRIVATE_RAW_PAYLOAD')");
 const rows=[
  ["a","trading212","PRIVATE_ACCOUNT_A","deposit","2026-01-01","CZK",1000,1000,"external"],
  ["b","trading212","PRIVATE_ACCOUNT_A","deposit","2026-12-31T23:59:59-05:00","CZK",250,250,"external"],
  ["c","trading212","PRIVATE_ACCOUNT_A","withdrawal","2026-01-02","CZK",-300,-300,"external"],
  ["d","trading212","PRIVATE_ACCOUNT_A","deposit","2026-01-02","CZK",-50,-50,"external"],
  ["e","trading212","PRIVATE_ACCOUNT_A","deposit","2026-01-02","EUR",20,null,"external"],
  ["f","trading212","PRIVATE_ACCOUNT_A","deposit","2026-01-02","EUR",null,500,"external"],
  ["g","trading212","PRIVATE_ACCOUNT_B","deposit","2027-01-01T00:00:00+02:00","EUR",30,750,"external"],
  ["h","trading212","PRIVATE_ACCOUNT_A","deposit","2026-02-30","CZK",999,999,"external"],
  ["i","trading212","PRIVATE_ACCOUNT_A","deposit","2026-01-03","CZK",400,400,"unclassified"],
  ["j","trading212","PRIVATE_ACCOUNT_A","withdrawal","2026-01-03","CZK",-200,-200,"internal"],
  ["k","trading212","PRIVATE_OTHER","deposit","2026-01-03","CZK",800,800,"external"],
  ["l","trading212","PRIVATE_ACCOUNT_A","deposit","2026-01-03","PRIVATE_INVALID",800,800,"external"],
  ["m","trading212","PRIVATE_ACCOUNT_A","buy","2026-01-03","CZK",-700,-700,"external"],
  ["n","manual","PRIVATE_OTHER","deposit","2026-01-03","CZK",700,700,"external"],
 ];
 for(const row of rows)add.run(...row);
 const state=db.prepare("INSERT INTO provider_sync_state VALUES('trading212',?,?)");
 for(const stream of ["orders","dividends","cash"])state.run("history_v3:"+stream+":complete","true");
 state.run("history_v3:cash:recent_cursor","");
 state.run("card_export_backfill_version","v3");
 state.run("card_export_backfill_complete_v3","true");
 state.run("card_export_backfill_end_v3","2026-01-01T00:00:00.000Z");
}
test("private statement evidence retains distinct scopes, years and currencies, missing and signed amounts",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());seed(db);
 const result=readCashReconciliationEvidence(db);
 assert.equal(result.statementComparison,"not_performed");
 assert.equal(result.count,12);
 assert.deepEqual(result.coverage,{orders:true,dividends:true,cash:false,csvHistorical:false});
 assert.equal(result.unassignedDateCount,1);assert.equal(result.unassignedAccountCount,1);assert.equal(result.invalidCurrencyCount,1);assert.equal(result.nonExternalCount,2);
 const find=(account,year,cur,kind,recordedScope)=>result.groups.find(g=>g.account===account&&g.year===year&&g.nativeCurrency===cur&&g.kind===kind&&g.recordedScope===recordedScope);
 const deposit=find("account-1",2026,"CZK","deposit","external");
 assert.equal(deposit.count,3);assert.equal(deposit.native.knownSignedSum,1200);assert.equal(deposit.unexpectedNativeDirectionCount,1);
 assert.equal(find("account-1",2026,"CZK","withdrawal","external").native.knownSignedSum,-300);
 const eur=find("account-1",2026,"EUR","deposit","external");
 assert.deepEqual(eur.native,{knownCount:1,missingCount:1,knownSignedSum:20});
 assert.deepEqual(eur.czk,{knownCount:1,missingCount:1,knownSignedSum:500});
 assert.equal(find("account-2",2027,"EUR","deposit","external").native.knownSignedSum,30);
 assert.equal(find("account-1",null,"CZK","deposit","external").native.knownSignedSum,999);
 assert.equal(find("account-1",2026,null,"deposit","external").native.knownSignedSum,null);
 assert.equal(find(null,2026,"CZK","deposit","external").native.knownSignedSum,800);
 assert.equal(result.groups.reduce((n,g)=>n+g.count,0),12);
 assert.ok(!JSON.stringify(result).includes("PRIVATE_"));
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,14);
});
test("private CLI reader accepts only standalone checkpoint and preserves its exact bytes",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-statement-test-"));
 try{
  const path=join(root,"financeos.sqlite"),db=new DatabaseSync(path);
  try{seed(db);}finally{db.close();}
  const checkpoint=await createUpgradeCheckpoint(root),before=await readFile(checkpoint);
  const evidence=await inspectCashReconciliation(checkpoint);
  assert.equal(evidence.count,12);
  assert.deepEqual(await readFile(checkpoint),before);
  await assert.rejects(inspectCashReconciliation(path),/pre-upgrade/);
 }finally{await rm(root,{recursive:true,force:true});}
});
