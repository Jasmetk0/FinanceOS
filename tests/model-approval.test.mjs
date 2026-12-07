import test from "node:test";
import assert from "node:assert/strict";
import {approvedModelHandoff,readModelApproval,createModelApprovalRegistry} from "../lib/server/model-approval.ts";
import {analyzeLocalEvidence,buildLocalQuestionHandoff} from "../lib/shared/local-analysis.ts";
const report=analyzeLocalEvidence({holdingValuesCzk:[50,20],accountCount:1,staleAccountCount:0,unreconciledAccountCount:0,unclassifiedFlowCount:0,performanceAccountCount:1,performanceStaleCount:0,recentMonths:[]});
const model="local:1";
const handoff=buildLocalQuestionHandoff(report,"risk","2026-12-01T10:00:00Z");
const body={model,confirmed:true,handoff:JSON.stringify(handoff,null,2)};
test("approval is bound to the exact canonical current evidence and model",()=>{
 assert.deepEqual(approvedModelHandoff(body,model,report),handoff);
 for(const patch of [{confirmed:false},{model:"other"},{extra:"private"},{handoff:body.handoff+" "},{handoff:body.handoff.replace("50","51")},{handoff:JSON.stringify({...handoff,extra:"x"},null,2)}]){
   if(patch.handoff===body.handoff)continue;
   assert.equal(approvedModelHandoff({...body,...patch},model,report),null);
 }
 const changed={...report,findings:report.findings.map(f=>f.id==="concentration"?{...f,detail:f.detail+" Changed."}:f)};
 assert.equal(approvedModelHandoff(body,model,changed),null);
});
test("approval request is JSON and bounded by actual bytes",async()=>{
 const req=value=>new Request("http://localhost/api",{method:"POST",headers:{"Content-Type":"application/json","Content-Length":"1"},body:JSON.stringify(value)});
 assert.deepEqual(await readModelApproval(req(body)),body);
 await assert.rejects(readModelApproval(req({value:"x".repeat(33000)})),/too large/);
 await assert.rejects(readModelApproval(new Request("http://localhost/api",{method:"POST",body:"x"})),/type/);
});

test("model approval grants are short-lived, scope-bound and single use",()=>{
 let now=1000;
 const registry=createModelApprovalRegistry(()=>now);
 const grant=registry.issue(model,body.handoff);
 assert.match(grant.token,/^[a-f0-9]{64}$/);
 assert.equal(grant.expiresAt,61000);
 assert.equal(registry.consume(grant.token,model,body.handoff),true);
 assert.equal(registry.consume(grant.token,model,body.handoff),false);
 const wrong=registry.issue(model,body.handoff);
 assert.equal(registry.consume(wrong.token,"other",body.handoff),false);
 assert.equal(registry.consume(wrong.token,model,body.handoff),false);
 const changed=registry.issue(model,body.handoff);
 assert.equal(registry.consume(changed.token,model,body.handoff+" "),false);
 const expired=registry.issue(model,body.handoff);
 now=expired.expiresAt;
 assert.equal(registry.consume(expired.token,model,body.handoff),false);
 const tokens=new Set();
 for(let i=0;i<64;i++)tokens.add(registry.issue(model,body.handoff).token);
 assert.equal(tokens.size,64);
 assert.equal(registry.issue(model,body.handoff),null);
 now+=60000;
 assert.ok(registry.issue(model,body.handoff));
});

test("custom question consent is exact, canonical and scoped; changing text invalidates the grant",()=>{
 const question="Co znamená toto zjištění?";
 const custom=buildLocalQuestionHandoff(report,"risk",handoff.receivedAt,question);
 const payload={...body,handoff:JSON.stringify(custom,null,2)};
 assert.deepEqual(approvedModelHandoff(payload,model,report),custom);
 assert.deepEqual(custom.evidence,handoff.evidence);
 for(const bad of [{...custom,customQuestion:""},{...custom,customQuestion:"x".repeat(301)},{...custom,customQuestion:"a\nb"},{...custom,customQuestion:null},{...custom,evidence:[...custom.evidence,...report.findings]}]){
   assert.equal(approvedModelHandoff({...payload,handoff:JSON.stringify(bad,null,2)},model,report),null);
 }
 const registry=createModelApprovalRegistry(()=>1000);
 const grant=registry.issue(model,payload.handoff);
 const changed=buildLocalQuestionHandoff(report,"risk",handoff.receivedAt,"Jiná otázka");
 assert.equal(registry.consume(grant.token,model,JSON.stringify(changed,null,2)),false);
 assert.equal(registry.consume(grant.token,model,payload.handoff),false);
});
