import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp,rm,readdir,writeFile,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createUpgradeCheckpoint} from "../scripts/upgrade-checkpoint.mjs";
import {createRecoveryRehearsal} from "../scripts/recovery-rehearsal.mjs";
import {inspectCheckpoint} from "../scripts/inspect-checkpoint.mjs";

test("rehearsal copies only verified database into fresh directories, preserving source and keys",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-rehearsal-test-"));
 try{
  const path=join(root,"financeos.sqlite"),key=join(root,"master.key");
  const db=new DatabaseSync(path);
  try{
   for(const table of ["accounts","assets","holdings","transactions","snapshots","connections"])db.exec("CREATE TABLE "+table+"(value TEXT)");
   db.prepare("INSERT INTO transactions VALUES(?)").run("synthetic transaction");
  }finally{db.close();}
  await writeFile(key,"synthetic-key-sentinel");
  const checkpoint=await createUpgradeCheckpoint(root),before=await readFile(checkpoint);
  const original=await inspectCheckpoint(checkpoint);
  const first=await createRecoveryRehearsal(checkpoint),second=await createRecoveryRehearsal(checkpoint);
  assert.notEqual(first.directory,second.directory);
  for(const copy of [first,second]){
    assert.equal(copy.sha256,original.sha256);
    assert.equal(copy.foreignKeys,"ok");
    assert.deepEqual(copy.counts,original.counts);
    assert.deepEqual(await readdir(copy.directory),["financeos.sqlite"]);
    assert.deepEqual(await readFile(copy.file),before);
  }
  assert.deepEqual(await readFile(checkpoint),before);
  assert.equal(await readFile(key,"utf8"),"synthetic-key-sentinel");
  await assert.rejects(createRecoveryRehearsal(path),/original pre-upgrade/);
  await assert.rejects(createRecoveryRehearsal(first.file),/original pre-upgrade/);
  await writeFile(checkpoint+"-wal","invalid");
  const dirs=await readdir(join(root,"recovery"));
  await assert.rejects(createRecoveryRehearsal(checkpoint),/sidecars/);
  assert.deepEqual(await readdir(join(root,"recovery")),dirs);
 }finally{await rm(root,{recursive:true,force:true});}
});

test("rehearsal refuses referentially inconsistent checkpoint without deleting it or touching keys",async()=>{
 const root=await mkdtemp(join(tmpdir(),"financeos-rehearsal-fk-"));
 try{
  const db=new DatabaseSync(join(root,"financeos.sqlite"));
  try{
   db.exec("PRAGMA foreign_keys=OFF; CREATE TABLE accounts(id TEXT PRIMARY KEY); CREATE TABLE assets(id TEXT PRIMARY KEY); CREATE TABLE holdings(account_id TEXT REFERENCES accounts(id)); CREATE TABLE transactions(account_id TEXT REFERENCES accounts(id)); CREATE TABLE snapshots(account_id TEXT REFERENCES accounts(id)); CREATE TABLE connections(value TEXT); INSERT INTO holdings VALUES ('missing-account');");
  }finally{db.close();}
  const key=join(root,"master.key");await writeFile(key,"synthetic-key-sentinel");
  const checkpoint=await createUpgradeCheckpoint(root),before=await readFile(checkpoint);
  const folders=await readdir(join(root,"recovery"));
  await assert.rejects(createRecoveryRehearsal(checkpoint),/foreign key check failed/);
  assert.deepEqual(await readdir(join(root,"recovery")),folders);
  assert.deepEqual(await readFile(checkpoint),before);
  assert.equal(await readFile(key,"utf8"),"synthetic-key-sentinel");
 }finally{await rm(root,{recursive:true,force:true});}
});
