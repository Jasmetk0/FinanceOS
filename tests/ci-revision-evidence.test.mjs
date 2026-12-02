import test from "node:test";
import assert from "node:assert/strict";
import {buildRevisionEvidence} from "../scripts/ci-revision-evidence.mjs";
const head="a".repeat(40),base="b".repeat(40),merge="c".repeat(40),risk="d".repeat(40);
const env={GITHUB_SHA:merge,GITHUB_EVENT_NAME:"pull_request",GITHUB_WORKFLOW:"CI",GITHUB_RUN_ID:"123",GITHUB_RUN_ATTEMPT:"1"};
const event={pull_request:{number:115,head:{sha:head},base:{sha:base}}};
const input={env,event,checkout:merge,parents:[base,head]};
test("revision evidence binds the actual tested merge to both PR revisions",()=>{
 const row=buildRevisionEvidence({...input,env:{...env,BASE_SHA:base}});
 assert.equal(row.testedRevision,merge);
 assert.equal(row.headRevision,head);
 assert.equal(row.baseRevision,base);
 assert.equal(row.benchmarkBaseline,base);
 assert.equal(row.prNumber,115);
 assert.equal(buildRevisionEvidence({...input,env:{...env,RISK_BASE_SHA:risk}}).benchmarkBaseline,risk);
});
test("stale checkout, merge parents and wrong baseline fail closed",()=>{
 for(const bad of [{checkout:head},{parents:[head,base]},{parents:[base,risk]},{env:{...env,BASE_SHA:risk}},{env:{...env,BASE_SHA:base,RISK_BASE_SHA:risk}},{event:{}}]){
  assert.throws(()=>buildRevisionEvidence({...input,...bad}));
 }
});
test("push and dispatch identify their checked-out revision without inventing PR data",()=>{
 const row=buildRevisionEvidence({env:{...env,GITHUB_EVENT_NAME:"workflow_dispatch",BASE_SHA:base},event:{},checkout:merge,parents:[]});
 assert.equal(row.headRevision,merge);
 assert.equal(row.baseRevision,null);
 assert.equal(row.prNumber,null);
 assert.equal(row.benchmarkBaseline,base);
});
