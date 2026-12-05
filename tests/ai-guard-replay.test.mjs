import test from "node:test";
import assert from "node:assert/strict";
import {replayGuardFixture} from "../scripts/replay-ai-guards.mjs";
test("historical replay keeps narrow reference groups and no semantic claim",()=>{
 const r=replayGuardFixture();
 assert.equal(r.overall.count,32);
 assert.equal(r.overall.byReference["exact-summary"].count,7);
 assert.equal(r.overall.byReference["known-content-error"].count,16);
 assert.equal(r.overall.byReference.unclassified.count,9);
 assert.equal(r.overall.byReference["exact-summary"].rejected,0);
 assert.ok(r.overall.byReference["known-content-error"].rejected>0);
 assert.ok(r.overall.byReference["known-content-error"].passed>0);
 assert.equal(r.deployable,false);
 assert.equal(r.trainingEligible,false);
 for(const a of Object.values(r.arms))assert.equal(a.count,8);
});
test("actual missing-value hallucination is rejected, qualitative falsehood remains a gap",()=>{
 const rows=replayGuardFixture().rows;
 const a=rows.find(r=>r.arm==="qwen-transfer"&&r.caseId==="transfer-4");
 assert.equal(a.numericPassed,false);
 assert.equal(a.guardPassed,false);
 const b=rows.find(r=>r.arm==="qwen-plain"&&r.caseId==="transfer-8");
 assert.equal(b.reference,"known-content-error");
 assert.equal(b.guardPassed,true);
 assert.equal(b.metricClaimsChecked,0);
});
