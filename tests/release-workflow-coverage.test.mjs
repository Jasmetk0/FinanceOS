import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const workflow=name=>readFileSync(new URL("../.github/workflows/"+name+".yml",import.meta.url),"utf8");
test("production benchmark covers privacy, recovery and dependency changes",()=>{
 const source=workflow("production-benchmark");
 for(const path of ["package.json","package-lock.json","scripts/preview*.mjs","scripts/upgrade-checkpoint.mjs","scripts/checkpoint-manifest.mjs","scripts/inspect-checkpoint.mjs","scripts/recovery-rehearsal.mjs","scripts/runtime-preflight.mjs","scripts/*.ps1","lib/server/preview-policy.ts","lib/shared/ai-export-aliases.ts","app/api/restore/**","app/api/health/**","app/api/connections/**","app/api/sync/**","app/api/xray/live/**","app/connections/**"])
  assert.ok(source.includes("- '"+path+"'"),path);
 assert.match(source,/workflow_dispatch:/);
});
test("risk benchmark covers changes to locked dependencies and the simulator",()=>{
 const source=workflow("risk-engine-benchmark");
 for(const path of ["package.json","package-lock.json","lib/simulator/**"])
  assert.ok(source.includes("- '"+path+"'"),path);
});
