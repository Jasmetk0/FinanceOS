import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {semanticEvaluationProtocol as protocol,lockedModelHashes} from "../training/semantic-evaluation-protocol.mjs";
import {assertLockedSemanticManifest,assertLockedSemanticModel,scoreLockedSemanticPredictions,verifyLockedSemanticCandidates} from "../scripts/verify-ai-semantic-evaluation-lock.mjs";
import {buildSemanticDiversityManifest} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
test("pre-test protocol freezes two candidates, split identities and research screens",()=>{
 assert.equal(protocol.candidates.length,2);
 assert.equal(protocol.candidates[0].members[0],"hybrid-baseline-repeat");
 assert.equal(protocol.candidates[1].members.length,8);
 assert.equal(protocol.candidates[1].policy.voteFraction,1);
 assert.equal(Object.keys(lockedModelHashes).length,8);
 assert.equal(protocol.testPreviouslyEvaluated,false);
 assert.equal(protocol.deployable,false);
 assert.ok(Object.isFrozen(protocol.candidates[1].members));
 assert.ok(Object.isFrozen(protocol.screens.conservative));
 assert.throws(()=>protocol.candidates[1].policy.voteFraction=0);
 assert.throws(()=>lockedModelHashes["hybrid-baseline"]="changed");
 assert.deepEqual(protocol.screens.reference,{minimumCorrect:54,maximumUnsupportedAccepted:1});
 assert.deepEqual(protocol.screens.conservative,{minimumAccepted:30,minimumAcceptedPrecisionNumerator:9,minimumAcceptedPrecisionDenominator:10,maximumUnsupportedAccepted:0});
});
test("manifest and weight identity checks fail closed on changes",()=>{
 const m=buildSemanticDiversityManifest();
 assert.doesNotThrow(()=>assertLockedSemanticManifest(m));
 for(const split of ["train","validation","test"]){
   const bad=structuredClone(m);bad.splits[split].sha256="wrong";
   assert.throws(()=>assertLockedSemanticManifest(bad),/Locked split changed/);
 }
 assert.throws(()=>assertLockedSemanticManifest({...m,datasetSha256:"wrong"}));
 assert.throws(()=>assertLockedSemanticModel("hybrid-baseline",{}),/Locked learned model changed/);
 assert.throws(()=>assertLockedSemanticModel("unknown",{}));
});
test("lock verification scorer rejects test input before inference",()=>{
 let reads=0;
 const predict=()=>{reads++;return {candidate:"abstain"};};
 assert.throws(()=>scoreLockedSemanticPredictions([{split:"test"}],predict,"test"));
 assert.throws(()=>scoreLockedSemanticPredictions([{split:"test"}],predict,"validation"));
 assert.equal(reads,0);
 const rows=[{id:"a",split:"validation",question:"x",target:{operation:"goal-rate"}},{id:"b",split:"validation",question:"y",target:{operation:null}}];
 const r=scoreLockedSemanticPredictions(rows,predict,"validation");
 assert.equal(r.correct,1);assert.equal(r.accepted,0);assert.equal(r.acceptedPrecision,null);
});
test("all eight learned identities reproduce verified validation outcomes",()=>{
 const r=verifyLockedSemanticCandidates();
 assert.equal(r.testEvaluated,false);assert.equal(r.trainingApproved,false);assert.equal(r.deployable,false);
 assert.match(r.protocolSha256,/^[a-f0-9]{64}$/);
 assert.equal(r.validation.reference.total,72);
 assert.equal(r.validation.reference.correct,58);
 assert.equal(r.validation.reference.unsupportedAccepted,0);
 assert.deepEqual(r.validation.conservative,{total:72,correct:46,accepted:42,correctAccepted:40,wrongAccepted:2,unsupportedAccepted:0,acceptedPrecision:40/42});
});
test("CLI cannot trigger a test evaluation",()=>{
 for(const args of [[],["--test"],["--synthetic-research-only","--test"]]){
   const r=spawnSync(process.execPath,["scripts/verify-ai-semantic-evaluation-lock.mjs",...args],{encoding:"utf8"});
   assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
