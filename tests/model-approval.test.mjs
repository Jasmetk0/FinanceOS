import test from "node:test";
import assert from "node:assert/strict";
import {approvedModelHandoff,readModelApproval} from "../lib/server/model-approval.ts";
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
