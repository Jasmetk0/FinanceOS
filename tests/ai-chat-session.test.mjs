import test from "node:test";
import assert from "node:assert/strict";
import {analyzeLocalEvidence,buildLocalQuestionHandoff,parseLocalConversationExcerpts} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,createModelApprovalRegistry} from "../lib/server/model-approval.ts";
import {addChatTurn,chatExcerpts,MAX_AI_CHAT_TURNS} from "../lib/shared/ai-chat-session.ts";
const report=analyzeLocalEvidence({holdingValuesCzk:[50,20],accountCount:1,staleAccountCount:0,unreconciledAccountCount:0,unclassifiedFlowCount:0,performanceAccountCount:1,performanceStaleCount:0,recentMonths:[]});
const date="2026-12-01T10:00:00Z",model="local:1",question="Co to znamená?";
const excerpt={question:"Předchozí dotaz",summary:"Neověřená odpověď."};
test("optional history is explicitly unverified and never changes current evidence",()=>{
 const plain=buildLocalQuestionHandoff(report,"risk",date,question);
 const withHistory=buildLocalQuestionHandoff(report,"risk",date,question,[excerpt]);
 assert.equal(plain.conversation,undefined);
 assert.deepEqual(withHistory.conversation,{status:"unverified-context",excerpts:[excerpt]});
 assert.deepEqual(withHistory.evidence,plain.evidence);
 assert.match(withHistory.instruction,/neověřený kontext/);
 for(const bad of [[],[excerpt,excerpt,excerpt],[{...excerpt,extra:"x"}],[{...excerpt,summary:"x".repeat(1201)}],[{...excerpt,question:"x\ny"}],[{...excerpt,summary:"x\u202ey"}],null]){
   assert.equal(parseLocalConversationExcerpts(bad),null);
   assert.equal(buildLocalQuestionHandoff(report,"risk",date,question,bad),null);
 }
 assert.equal(buildLocalQuestionHandoff(report,"risk",date,undefined,[excerpt]),null);
});
test("current canonical evidence and consent bind exact historical excerpt text",()=>{
 const handoff=buildLocalQuestionHandoff(report,"risk",date,question,[excerpt]);
 const payload={model,confirmed:true,handoff:JSON.stringify(handoff,null,2)};
 assert.deepEqual(approvedModelHandoff(payload,model,report),handoff);
 const changed=buildLocalQuestionHandoff(report,"risk",date,question,[{...excerpt,summary:"Jiný text"}]);
 const changedText=JSON.stringify(changed,null,2);
 const registry=createModelApprovalRegistry(()=>1000);
 const grant=registry.issue(model,payload.handoff);
 assert.equal(registry.consume(grant.token,model,changedText),false);
 assert.equal(registry.consume(grant.token,model,payload.handoff),false);
 for(const bad of [{...handoff,conversation:{...handoff.conversation,status:"verified"}},{...handoff,conversation:{excerpts:[excerpt],extra:"x"}},{...handoff,conversation:null}]){
   assert.equal(approvedModelHandoff({...payload,handoff:JSON.stringify(bad,null,2)},model,report),null);
 }
});
test("session threads isolate history, cap turns, deduplicate results and select only same topic",()=>{
 const turn=(id,topic="risk")=>({id,topic,question:id,model,receivedAt:date,summary:"Summary "+id,evidence:[]});
 const empty=[{id:"a",turns:[]},{id:"b",turns:[]}];
 let threads=empty;
 for(const t of [turn("one"),turn("two","data"),turn("three"),turn("four")])threads=addChatTurn(threads,"a",t);
 assert.deepEqual(chatExcerpts(threads[0],"risk").map(x=>x.question),["three","four"]);
 assert.deepEqual(chatExcerpts(threads[0],"data").map(x=>x.question),["two"]);
 assert.deepEqual(chatExcerpts(threads[1],"risk"),[]);
 assert.deepEqual(empty[0].turns,[]);
 assert.equal(addChatTurn(threads,"a",turn("four"))[0].turns.length,4);
 assert.deepEqual(addChatTurn(threads,"unknown",turn("five")),threads);
 for(let i=0;i<20;i++)threads=addChatTurn(threads,"a",turn("extra-"+i));
 assert.equal(threads[0].turns.length,MAX_AI_CHAT_TURNS);
 assert.equal(threads[1].turns.length,0);
});
