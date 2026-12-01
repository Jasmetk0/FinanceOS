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
