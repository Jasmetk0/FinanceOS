import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp,readFile,writeFile,mkdir,rm} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createUpgradeCheckpoint} from "../scripts/upgrade-checkpoint.mjs";
import {readCashReconciliationEvidence,inspectCashReconciliation,compareCashStatement} from "../scripts/inspect-trading212-statement.mjs";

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

const header="account,year,currency,kind,count,signedTotal\n";
test("normalized independent aggregates compare union within explicit account-year scope",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());seed(db);
 const evidence=readCashReconciliationEvidence(db);
 const comparison=compareCashStatement(evidence,header+[
  "account-1,2026,CZK,deposit,3,1200",
  "account-1,2026,CZK,withdrawal,2,-300",
  "account-1,2026,EUR,deposit,2,20",
  "account-1,2026,USD,deposit,1,55",
  "account-1,2026,GBP,withdrawal,0,0",
 ].join("\n"));
 assert.equal(comparison.completeHistoryProven,false);
 assert.deepEqual(comparison.selectedAccountYears,[["account-1",2026]]);
 assert.deepEqual(comparison.statusCounts,{aggregate_equal:2,difference:1,not_supplied:0,no_stored_group:1,missing_native_amount:1});
 const find=(cur,kind)=>comparison.groups.find(g=>g.currency===cur&&g.kind===kind);
 assert.equal(find("CZK","deposit").stored.unexpectedDirectionCount,1);
 assert.equal(find("CZK","withdrawal").countDelta,-1);
 assert.equal(find("CZK","withdrawal").amountDelta,0);
 assert.equal(find("EUR","deposit").stored.missingCount,1);
 assert.equal(find("USD","deposit").amountDelta,-55);
 assert.equal(find("GBP","withdrawal").status,"aggregate_equal");
 assert.equal(comparison.review.unassignedDateCount,1);
 assert.equal(comparison.review.coverage.cash,false);
 assert.ok(!JSON.stringify(comparison).includes("PRIVATE_"));
 const partial=compareCashStatement(evidence,header+"account-1,2026,CZK,deposit,3,1200");
 assert.equal(partial.statusCounts.not_supplied,2);
 assert.ok(partial.groups.every(g=>g.account==="account-1"&&g.year===2026));
});
test("reject malformed or duplicate normalized statement groups and never accept guessed identities",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());seed(db);
 const evidence=readCashReconciliationEvidence(db),valid="account-1,2026,CZK,deposit,3,1200";
 for(const input of ["",header,header+valid+"\n"+valid,header+"account-9,2026,CZK,deposit,3,1200",
  header+"account-1,2026,GBX,deposit,3,1200",header+"account-1,2026,CZK,deposit,0,1",
  header+"account-1,2026,CZK,deposit,-1,1200",header+"account-1,2026,CZK,deposit,3,1e3",
  header+"account-1,2026,CZK,deposit,3,NaN",header+"account-1,2026,CZK,deposit,3,1.123456789",
  header+"account-1,2026,CZK,transfer,3,1200",header+"account-1,2026,CZK,deposit,3",
  "account,year,currency,kind,count,wrong\n"+valid])assert.throws(()=>compareCashStatement(evidence,input));
});

test("real CLI generates private JSON and fails safely for invalid file inputs",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-statement-cli-"));
 try{
  const path=join(root,"financeos.sqlite"),db=new DatabaseSync(path);
  try{seed(db);}finally{db.close();}
  const checkpoint=await createUpgradeCheckpoint(root),original=await readFile(checkpoint);
  const script=fileURLToPath(new URL("../scripts/inspect-trading212-statement.mjs",import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:"utf8",timeout:30000,maxBuffer:2*1024*1024});
  const plain=run(checkpoint);
  assert.equal(plain.status,0,plain.stderr);assert.equal(JSON.parse(plain.stdout).statementComparison,"not_performed");
  const file=join(root,"statement.csv");
  const valid=header+"account-1,2026,CZK,deposit,3,1199";
  await writeFile(file,valid);
  const comparison=run(checkpoint,file);
  assert.equal(comparison.status,0,comparison.stderr);
  const parsed=JSON.parse(comparison.stdout);
  assert.equal(parsed.comparison.completeHistoryProven,false);
  assert.equal(parsed.comparison.statusCounts.difference,1);
  assert.ok(!comparison.stdout.includes("PRIVATE_"));
  assert.equal(await readFile(file,"utf8"),valid);
  const directory=join(root,"not-a-file");await mkdir(directory);
  for(const [name,bytes] of [["bad.csv",header+"PRIVATE_UNKNOWN_ACCOUNT,2026,CZK,deposit,1,1"],
   ["encoding.csv",Buffer.from([0xc3,0x28])],["large.csv",Buffer.alloc(2*1024*1024+1,65)]]){
   const invalid=join(root,name);await writeFile(invalid,bytes);
   const result=run(checkpoint,invalid);
   assert.equal(result.status,1);
   assert.equal(result.stdout,"");
   assert.match(result.stderr,/Private cash reconciliation failed/);
   assert.ok(!result.stderr.includes("PRIVATE_UNKNOWN_ACCOUNT"));
   assert.ok(!result.stderr.includes(root));
  }
  for(const invalid of [directory,join(root,"absent.csv")]){
   const result=run(checkpoint,invalid);
   assert.equal(result.status,1);assert.equal(result.stdout,"");
  }
  const live=run(path,file);assert.equal(live.status,1);assert.equal(live.stdout,"");
  assert.deepEqual(await readFile(checkpoint),original);
 }finally{await rm(root,{recursive:true,force:true});}
});
