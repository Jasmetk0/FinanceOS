import test from "node:test";
import assert from "node:assert/strict";
import {readBackupRows,validateBackupKeys} from "../lib/server/backup-evidence.ts";
import {logicalRows} from "../scripts/benchmark-full-restore.mjs";
test("backup collections fail closed rather than discarding invalid rows",()=>{
 assert.deepEqual(readBackupRows(undefined),[]);assert.deepEqual(readBackupRows([]),[]);
 for(const value of [null,{},[null],[[]],[1],["x"]])assert.throws(()=>readBackupRows(value));
 const row={id:"a",provider:"kraken",external_id:"t1"};
 const check=rows=>validateBackupKeys(rows,["id","provider","external_id"],[["id"],["provider","external_id"]]);
 assert.doesNotThrow(()=>check([row,{...row,id:"b",external_id:"t2"}]));
 for(const rows of [[{...row,id:" "}],[{...row,id:1}],[row,row],[row,{...row,id:"b"}]])assert.throws(()=>check(rows));
});
test("logical backup comparison ignores only generated row IDs and order",()=>{
 const a=[{id:1,account_id:"a",quality:"partial",raw_json:"{}"},{id:2,account_id:"b",quality:"verified",raw_json:null}];
 const b=[{...a[1],id:10},{...a[0],id:11}];
 assert.deepEqual(logicalRows("snapshots",a),logicalRows("snapshots",b));
 assert.notDeepEqual(logicalRows("snapshots",a),logicalRows("snapshots",[{...a[0],quality:"verified"},a[1]]));
 assert.notDeepEqual(logicalRows("transactions",a),logicalRows("transactions",b));
});
