import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp,rm,readdir,writeFile,readFile,copyFile,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {createUpgradeCheckpoint} from "../scripts/upgrade-checkpoint.mjs";

test("checkpoint captures committed WAL data without changing source and never overwrites a previous copy",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"financeos-checkpoint-test-"));
 const db=new DatabaseSync(join(dir,"financeos.sqlite"));
 try{
  db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE ledger(value INTEGER); INSERT INTO ledger VALUES(123);");
  const first=await createUpgradeCheckpoint(dir);
  db.exec("INSERT INTO ledger VALUES(456)");
  const second=await createUpgradeCheckpoint(dir);
  assert.notEqual(first,second);
  assert.deepEqual(await readdir(dirname(first)),["financeos.sqlite"]);
  assert.deepEqual(await readdir(dirname(second)),["financeos.sqlite"]);
  assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode,"wal");
  for(const [file,expected] of [[first,[123]],[second,[123,456]]]){
    const copy=new DatabaseSync(file,{readOnly:true});
    try{
     assert.deepEqual(copy.prepare("SELECT value FROM ledger ORDER BY value").all().map(row=>row.value),expected);
     assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    }finally{copy.close();}
  }
  assert.equal(db.prepare("SELECT SUM(value) AS n FROM ledger").get().n,579);
  const isolated=join(dir,"restore-rehearsal");
  await mkdir(isolated);
  const standalone=join(isolated,"financeos.sqlite");
  await copyFile(first,standalone);
  const restored=new DatabaseSync(standalone,{readOnly:true});
  try{
    assert.equal(restored.prepare("PRAGMA journal_mode").get().journal_mode,"delete");
    assert.equal(restored.prepare("SELECT SUM(value) AS n FROM ledger").get().n,123);
    assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  }finally{restored.close();}
  assert.deepEqual(await readdir(isolated),["financeos.sqlite"]);
 }finally{db.close();await rm(dir,{recursive:true,force:true});}
});
test("first installation skips checkpoint and damaged database is never published",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"financeos-checkpoint-test-"));
 try{
  assert.equal(await createUpgradeCheckpoint(dir),null);
  assert.deepEqual(await readdir(dir),[]);
  const path=join(dir,"financeos.sqlite");
  await writeFile(path,"not a sqlite database");
  await assert.rejects(createUpgradeCheckpoint(dir));
  assert.equal(await readFile(path,"utf8"),"not a sqlite database");
  assert.deepEqual(await readdir(join(dir,"recovery")),[]);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("optional checkpoint manifest records revisions and detects mismatched fingerprints",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-manifest-test-"));
 try{
  const db=new DatabaseSync(join(root,"financeos.sqlite"));
  try{
   for(const table of ["accounts","assets","holdings","transactions","snapshots","connections"])db.exec("CREATE TABLE "+table+"(value TEXT)");
  }finally{db.close();}
  const {inspectCheckpoint}=await import("../scripts/inspect-checkpoint.mjs");
  const previous="a".repeat(40),target="b".repeat(40);
  const file=await createUpgradeCheckpoint(root,{previous,target});
  const result=await inspectCheckpoint(file);
  assert.equal(result.manifest.previousBuiltRevision,previous);
  assert.equal(result.manifest.requestedRevision,target);
  assert.equal(result.manifest.sha256,result.sha256);
  assert.equal(result.manifest.bytes,result.bytes);
  const manifestPath=join(dirname(file),"checkpoint.json");
  const manifest=JSON.parse(await readFile(manifestPath,"utf8"));
  await writeFile(manifestPath,JSON.stringify({...manifest,sha256:"0".repeat(64)}));
  await assert.rejects(inspectCheckpoint(file),/manifest verification failed/);
  const old=await createUpgradeCheckpoint(root);
  assert.equal((await inspectCheckpoint(old)).manifest,null);
  await assert.rejects(createUpgradeCheckpoint(root,{previous:"bad",target}));
 }finally{await rm(root,{recursive:true,force:true});}
});

test("missing main database with orphan journals is never mistaken for a fresh installation",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"financeos-orphan-journal-"));
 try{
  for(const suffix of ["-wal","-shm","-journal"]){
   const file=join(dir,"financeos.sqlite"+suffix);
   await writeFile(file,"synthetic orphan journal");
   await assert.rejects(createUpgradeCheckpoint(dir),/manual recovery required/);
   assert.equal(await readFile(file,"utf8"),"synthetic orphan journal");
   assert.deepEqual(await readdir(dir),["financeos.sqlite"+suffix]);
   await rm(file);
  }
  assert.equal(await createUpgradeCheckpoint(dir),null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
