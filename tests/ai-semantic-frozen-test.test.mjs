import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {assertFrozenEvaluationInputs,summarizeFrozenPredictions,assessFrozenResearchScreen,scoreFrozenCandidate} from "../scripts/evaluate-ai-semantic-frozen-test.mjs";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
test("frozen test inventory and protocol match without inference",()=>{
 const m=buildSemanticDiversityManifest(),rows=buildSemanticDiversityCorpus().filter(r=>r.split==="test");
 assert.doesNotThrow(()=>assertFrozenEvaluationInputs(m,rows));
 assert.throws(()=>assertFrozenEvaluationInputs(m,rows.slice(1)),/Frozen test rows changed/);
 assert.throws(()=>assertFrozenEvaluationInputs(m,[...rows].reverse()),/Frozen test rows changed/);
 const bad=structuredClone(rows);bad[0].question+="!";
 assert.throws(()=>assertFrozenEvaluationInputs(m,bad),/Frozen test rows changed/);
 assert.throws(()=>assertFrozenEvaluationInputs({...m,datasetSha256:"wrong"},rows));
});
test("metric definitions distinguish all accepted errors and rejected supported rows",()=>{
 const obs=[
  {expected:"a",candidate:"a",top3:["a","b"]},
  {expected:"b",candidate:"a",top3:["a","b"]},
  {expected:"a",candidate:"abstain",top3:["a"]},
  {expected:"abstain",candidate:"a",top3:["a"]},
  {expected:"abstain",candidate:"abstain",top3:[]}
 ];
 assert.deepEqual(summarizeFrozenPredictions(obs),{total:5,supported:3,unsupported:2,correct:2,accuracy:.4,rawTop3Correct:3,
   accepted:3,correctAccepted:1,wrongAccepted:2,unsupportedAccepted:1,rejectedSupported:1,rejectedUnsupported:1,
   acceptedPrecision:1/3,coverage:.6,supportedRecall:1/3});
 const none=summarizeFrozenPredictions([{expected:"abstain",candidate:"abstain",top3:[]}]);
 assert.equal(none.acceptedPrecision,null);assert.equal(none.supportedRecall,null);
 assert.equal(none.correct,1);
});
test("predeclared screens include exact boundaries and do not grant release",()=>{
 const reference={total:72,correct:54,unsupportedAccepted:1};
 assert.equal(assessFrozenResearchScreen("reference",reference).passed,true);
 assert.equal(assessFrozenResearchScreen("reference",{...reference,correct:53}).passed,false);
 assert.equal(assessFrozenResearchScreen("reference",{...reference,unsupportedAccepted:2}).passed,false);
 const conservative={total:72,accepted:30,correctAccepted:27,unsupportedAccepted:0};
 assert.deepEqual(assessFrozenResearchScreen("conservative",conservative),{checks:{acceptedCount:true,acceptedPrecision:true,unsupportedAccepted:true},passed:true,releaseAuthorized:false});
 for(const change of [{accepted:29,correctAccepted:29},{correctAccepted:26},{unsupportedAccepted:1},{accepted:0,correctAccepted:0}]){
   assert.equal(assessFrozenResearchScreen("conservative",{...conservative,...change}).passed,false);
 }
 assert.throws(()=>assessFrozenResearchScreen("reference",{...reference,total:71}));
 assert.throws(()=>assessFrozenResearchScreen("unknown",reference));
});
test("scoring checks split and valid complete class rankings on mock rows only",()=>{
 const classes=["abstain",...Array.from({length:33},(_,i)=>"c"+i)];
 const row={id:"toy",split:"test",question:"fictional example",target:{operation:"c0"}};
 let calls=0;
 const prediction=()=>{calls++;return {candidate:"c0",ranking:["c0",...classes.filter(c=>c!=="c0")]};};
 assert.throws(()=>scoreFrozenCandidate([{...row,split:"validation"}],prediction,classes));
 assert.equal(calls,0);
 assert.equal(scoreFrozenCandidate([row],prediction,classes).metrics.correct,1);
 assert.equal(calls,1);
 assert.throws(()=>scoreFrozenCandidate([row],()=>({candidate:"c0",ranking:[]}),classes));
 assert.throws(()=>scoreFrozenCandidate([row],()=>({candidate:"c0",ranking:classes}),classes));
 const abstain=scoreFrozenCandidate([row],()=>({candidate:"abstain",ranking:classes}),classes);
 assert.equal(abstain.metrics.rejectedSupported,1);
 assert.equal(abstain.metrics.rawTop3Correct,1);
});
test("CLI rejects anything other than explicit locked protocol flag without running real test inference",()=>{
 for(const args of [[],["--test"],["--synthetic-research-only"],["--locked-frozen-test-v1","extra"]]){
   const r=spawnSync(process.execPath,["scripts/evaluate-ai-semantic-frozen-test.mjs",...args],{encoding:"utf8"});
   assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
