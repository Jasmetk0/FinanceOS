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
