import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp,mkdir,rm,readdir,writeFile,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {createHash} from "node:crypto";
import {inspectCheckpoint} from "../scripts/inspect-checkpoint.mjs";
import {createUpgradeCheckpoint} from "../scripts/upgrade-checkpoint.mjs";

test("inspector reports only integrity, fingerprint and aggregate counts without changing files",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-inspect-test-"));
 try{
  const path=join(root,"financeos.sqlite");
  const db=new DatabaseSync(path);
  try{
   for(const table of ["accounts","assets","holdings","transactions","snapshots","connections"])db.exec("CREATE TABLE "+table+"(value TEXT)");
   db.prepare("INSERT INTO connections VALUES(?)").run("SYNTHETIC_PRIVATE_CONNECTION_SECRET");
   db.prepare("INSERT INTO transactions VALUES(?)").run("SYNTHETIC_PRIVATE_NOTE");
  }finally{db.close();}
  const file=await createUpgradeCheckpoint(root);
  const bytes=await readFile(file);
  const result=await inspectCheckpoint(file);
  assert.equal(result.integrity,"ok");
  assert.equal(result.foreignKeys,"ok");
  assert.equal(result.standalone,true);
  assert.equal(result.sha256,createHash("sha256").update(bytes).digest("hex"));
  assert.equal(result.bytes,bytes.length);
  assert.equal(result.counts.connections,1);
  assert.equal(result.counts.transactions,1);
  assert.ok(!JSON.stringify(result).includes("SYNTHETIC_PRIVATE"));
  assert.deepEqual(await readFile(file),bytes);
  assert.deepEqual(await readdir(dirname(file)),["financeos.sqlite"]);
  await assert.rejects(inspectCheckpoint(path),/pre-upgrade/);
  await writeFile(file+"-wal","unexpected");
  await assert.rejects(inspectCheckpoint(file),/sidecars/);
 }finally{await rm(root,{recursive:true,force:true});}
});
test("inspector rejects unrelated SQLite databases and corrupt files",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-inspect-test-"));
 try{
  const dir=join(root,"pre-upgrade-fake");
  await mkdir(dir);
  const file=join(dir,"financeos.sqlite");
  const db=new DatabaseSync(file);
  db.exec("CREATE TABLE unrelated(id INTEGER)");db.close();
  await assert.rejects(inspectCheckpoint(file),/required FinanceOS tables/);
  await writeFile(file,"invalid sqlite");
  await assert.rejects(inspectCheckpoint(file));
 }finally{await rm(root,{recursive:true,force:true});}
});

test("inspector rejects standalone WAL-format files before SQLite can create sidecars",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-inspect-wal-"));
 try{
  const dir=join(root,"pre-upgrade-wal");await mkdir(dir);
  const file=join(dir,"financeos.sqlite");
  const db=new DatabaseSync(file);
  try{
   db.exec("PRAGMA journal_mode=WAL");
   for(const table of ["accounts","assets","holdings","transactions","snapshots","connections"])db.exec("CREATE TABLE "+table+"(value TEXT)");
  }finally{db.close();}
  const before=await readFile(file);
  assert.equal(before[18],2);assert.equal(before[19],2);
  assert.deepEqual(await readdir(dir),["financeos.sqlite"]);
  await assert.rejects(inspectCheckpoint(file),/standalone rollback journal format/);
  assert.deepEqual(await readFile(file),before);
  assert.deepEqual(await readdir(dir),["financeos.sqlite"]);
 }finally{await rm(root,{recursive:true,force:true});}
});

test("physical integrity is not enough: declared foreign key violations reject inspection without mutating backup",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-inspect-fk-"));
 try{
  const path=join(root,"financeos.sqlite");
  const db=new DatabaseSync(path);
  try{
   db.exec("PRAGMA foreign_keys=OFF; CREATE TABLE accounts(id TEXT PRIMARY KEY); CREATE TABLE assets(id TEXT PRIMARY KEY); CREATE TABLE holdings(account_id TEXT REFERENCES accounts(id),asset_id TEXT REFERENCES assets(id)); CREATE TABLE transactions(account_id TEXT REFERENCES accounts(id)); CREATE TABLE snapshots(account_id TEXT REFERENCES accounts(id)); CREATE TABLE connections(value TEXT); INSERT INTO accounts VALUES ('a'); INSERT INTO assets VALUES ('x'); INSERT INTO holdings VALUES ('a','x'); INSERT INTO transactions VALUES ('a');");
   const valid=await createUpgradeCheckpoint(root);
   assert.equal((await inspectCheckpoint(valid)).foreignKeys,"ok");
   db.prepare("INSERT INTO transactions VALUES(?)").run("PRIVATE_ORPHAN_IDENTIFIER");
   assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
   const invalid=await createUpgradeCheckpoint(root);
   const before=await readFile(invalid);
   await assert.rejects(inspectCheckpoint(invalid),error=>error.message==="Checkpoint foreign key check failed."&&!error.message.includes("PRIVATE_ORPHAN_IDENTIFIER"));
   assert.deepEqual(await readFile(invalid),before);
   assert.deepEqual(await readdir(dirname(invalid)),["financeos.sqlite"]);
   assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,2);
  }finally{db.close();}
 }finally{await rm(root,{recursive:true,force:true});}
});
