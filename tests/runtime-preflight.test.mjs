import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {requireSupportedNode,checkRuntime} from "../scripts/runtime-preflight.mjs";
test("runtime preflight rejects old or malformed Node versions",()=>{
 for(const version of ["v18.0.0","v20.19.0","v22.15.0","v23.9.0","24","unknown"])assert.throws(()=>requireSupportedNode(version),/Node.js 24/);
 for(const version of ["v24.0.0","v24.22.3","v25.0.0"])assert.doesNotThrow(()=>requireSupportedNode(version));
});
test("runtime preflight verifies a real in-memory SQLite transaction",async()=>{
 await checkRuntime();
 await assert.rejects(checkRuntime("v24.0.0",async()=>{throw Error("private diagnostic");}),/SQLite runtime failed/);
 await assert.rejects(checkRuntime("v22.0.0",async()=>{throw Error("must not load");}),/Node.js 24/);
});
test("launcher preflight precedes managed process shutdown and dependency installation",()=>{
 const source=readFileSync(new URL("../scripts/start-financeos.ps1",import.meta.url),"utf8").replace(/\r\n/g,"\n");
 const preflight=source.indexOf("$preflightOutput = & $node.Source $preflight");
 const shutdown=source.indexOf("\n        Stop-ManagedProcesses\n");
 assert.ok(preflight>=0 && shutdown>preflight);
 assert.ok(source.indexOf("package-lock.json is missing.")<shutdown);
 const install=source.indexOf("Installing exact npm dependencies");
 assert.ok(install>shutdown);
 const checkpoint=source.indexOf("$checkpointOutput = & $node.Source $checkpointScript");
 assert.ok(checkpoint>shutdown && checkpoint<install,"checkpoint must follow process shutdown and precede dependency installation");
 assert.ok(source.indexOf("FinanceOS could not create a verified pre-upgrade database checkpoint.")>checkpoint);
});
