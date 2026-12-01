import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync,rmSync,statSync} from "node:fs";
import {basename} from "node:path";
import {parsePreviewArgs,createPreviewEnvironment} from "../scripts/preview-config.mjs";

test("preview accepts only explicit valid non-production ports",()=>{
 assert.deepEqual(parsePreviewArgs([]),{port:3001});
 assert.deepEqual(parsePreviewArgs(["--port","4321"]),{port:4321});
 assert.deepEqual(parsePreviewArgs(["--help"]),{help:true});
 for(const args of [["--port","3000"],["--port","80"],["--port","65536"],["--port","123.5"],["--port",""],["--data-dir","real"],["--port","3001","--other"]])
   assert.throws(()=>parsePreviewArgs(args));
});
test("preview creates fresh isolated directories and overrides inherited runtime paths",t=>{
 const parent={FINANCEOS_DATA_DIR:"original-profile",FINANCEOS_PREVIEW:"0",FINANCEOS_EXTERNAL_PRICE_FETCH:"on",NEXT_TELEMETRY_DISABLED:"0",PATH:"example"};
 const first=createPreviewEnvironment(parent);
 t.after(()=>rmSync(first.dataDir,{recursive:true,force:true}));
 const second=createPreviewEnvironment(parent);
 t.after(()=>rmSync(second.dataDir,{recursive:true,force:true}));
 assert.notEqual(first.dataDir,second.dataDir);
 for(const result of [first,second]){
   assert.match(basename(result.dataDir),/^financeos-preview-/);
   assert.ok(statSync(result.dataDir).isDirectory());
   assert.deepEqual(readdirSync(result.dataDir),[]);
   assert.equal(result.env.FINANCEOS_DATA_DIR,result.dataDir);
   assert.equal(result.env.FINANCEOS_PREVIEW,"1");
   assert.equal(result.env.FINANCEOS_EXTERNAL_PRICE_FETCH,"off");
   assert.equal(result.env.NEXT_TELEMETRY_DISABLED,"1");
   assert.equal(result.env.PATH,"example");
 }
 assert.equal(parent.FINANCEOS_DATA_DIR,"original-profile");
 assert.equal(parent.FINANCEOS_PREVIEW,"0");
 assert.equal(parent.FINANCEOS_EXTERNAL_PRICE_FETCH,"on");
});
