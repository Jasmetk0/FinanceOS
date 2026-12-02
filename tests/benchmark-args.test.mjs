import test from "node:test";
import assert from "node:assert/strict";
import { parseBenchmarkArgs } from "../scripts/benchmark-args.mjs";
test("baseline CLI defaults to no workspace check",()=>{
 assert.equal(parseBenchmarkArgs([]).workspaceCheck,false);
 assert.equal(parseBenchmarkArgs(["--as-of","2026-11-30","--browser-dir","test"]).workspaceCheck,false);
});
test("candidate workspace flag does not consume following report argument",()=>{
 const parsed=parseBenchmarkArgs(["--as-of","2026-11-30","--browser-dir","test","--workspace-check","--report","candidate.json"]);
 assert.equal(parsed.workspaceCheck,true);
 assert.ok(parsed.reportPath.endsWith("candidate.json"));
 assert.throws(()=>parseBenchmarkArgs(["--workspace-check"]));
 assert.throws(()=>parseBenchmarkArgs(["--browser-dir","test"]));
 assert.throws(()=>parseBenchmarkArgs(["--samples","0"]));
});
