import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {semanticSelectivePolicies,selectSemanticCandidate,evaluateSemanticSelectivePolicy,semanticSelectiveFrontier} from "../training/semantic-selective.mjs";
import {runSemanticSelectiveExperiment} from "../scripts/experiment-ai-semantic-selective.mjs";
import {runSemanticClassifierExperiment} from "../scripts/experiment-ai-semantic-classifier.mjs";
const prediction=(candidate,margin=.1,knownFeatures=20)=>({candidate,margin,knownFeatures});
const policy={id:"example",kind:"hybrid",agreement:["char"],minMargin:.04,minFeatures:1};
test("uncertain, tied, unknown and disagreeing candidates abstain",()=>{
 assert.deepEqual(selectSemanticCandidate({hybrid:prediction("abstain")},policy),{candidate:"abstain",reason:"model-abstention"});
 for(const p of [prediction("goal-rate",0),prediction("goal-rate",.039),prediction("goal-rate",NaN),prediction("goal-rate",null)]){
  assert.equal(selectSemanticCandidate({hybrid:p,char:p},policy).reason,"insufficient-separation");
 }
 const p=prediction("goal-rate",.04);
 assert.equal(selectSemanticCandidate({hybrid:p,char:prediction("goal-income")},policy).reason,"model-disagreement");
 assert.equal(selectSemanticCandidate({hybrid:p},policy).candidate,"abstain");
 assert.equal(selectSemanticCandidate({hybrid:p,char:p},policy).candidate,"goal-rate");
 assert.equal(selectSemanticCandidate({hybrid:prediction("goal-rate",.5,0)},policy).candidate,"abstain");
});
test("selection distinguishes correct acceptance, wrong acceptance and rejection",()=>{
 const obs=[
  ["goal-rate","goal-rate"],["goal-income","goal-rate"],["abstain","goal-rate"],["abstain","abstain"],["goal-income","abstain"]
 ].map(([expected,candidate],i)=>({id:String(i),split:"validation",expected,predictions:{hybrid:prediction(candidate),char:prediction(candidate)}}));
 const e=evaluateSemanticSelectivePolicy(obs,policy);
 assert.equal(e.total,5);assert.equal(e.accepted,3);assert.equal(e.correctAccepted,1);assert.equal(e.wrongAccepted,2);
 assert.equal(e.unsupportedAccepted,1);assert.equal(e.rejectedUnsupported,1);assert.equal(e.rejectedSupported,1);
 assert.equal(e.correct,2);assert.equal(e.acceptedPrecision,1/3);assert.equal(e.supportedRecall,1/3);
 const none=evaluateSemanticSelectivePolicy(obs,{...policy,minMargin:1});
 assert.equal(none.accepted,0);assert.equal(none.acceptedPrecision,null);assert.equal(none.rejectedSupported,3);
 assert.throws(()=>evaluateSemanticSelectivePolicy([{...obs[0],split:"test"}],policy));
});
test("frontier includes nondominated tradeoffs and does not choose a deployment policy",()=>{
 const result=(id,correctAccepted,wrongAccepted,unsupportedAccepted)=>({policy:{id},evaluation:{correctAccepted,wrongAccepted,unsupportedAccepted}});
 assert.deepEqual(semanticSelectiveFrontier([result("a",10,2,1),result("b",9,2,1),result("c",8,0,0),result("d",10,2,1)]),["a","c","d"]);
});
test("40 policies are evaluated on the same development rows with monotone acceptance",()=>{
 const r=runSemanticSelectiveExperiment(),base=runSemanticClassifierExperiment();
 assert.equal(r.policyCount,40);assert.equal(r.validationRows,72);assert.equal(r.trainingRows,254);
 assert.equal(r.testEvaluated,false);assert.equal(r.selectedPolicy,null);assert.equal(r.confidenceCalibrated,false);assert.equal(r.deployable,false);
 assert.equal(r.datasetSha256,base.datasetSha256);assert.deepEqual(r.modelIdentities,base.experiments.map(e=>({kind:e.kind,modelSha256:e.modelSha256})));
 assert.deepEqual(r.results.map(x=>x.policy),semanticSelectivePolicies());
 const ids=base.experiments[0].evaluation.observations.map(o=>o.id);
 for(const {evaluation:e} of r.results){
   assert.deepEqual(e.observations.map(o=>o.id),ids);
   assert.equal(e.total,72);assert.equal(e.supported,66);assert.equal(e.unsupported,6);
   assert.equal(e.accepted,e.correctAccepted+e.wrongAccepted);
   assert.equal(e.unsupported,e.unsupportedAccepted+e.rejectedUnsupported);
   assert.equal(e.total,e.accepted+e.rejectedSupported+e.rejectedUnsupported);
   assert.equal(Object.values(e.reasons).reduce((a,b)=>a+b,0),72);
   assert.equal(e.acceptedPrecision,e.accepted?e.correctAccepted/e.accepted:null);
 }
 for(let i=0;i<r.results.length;i+=8){
   const group=r.results.slice(i,i+8);
   for(let j=1;j<group.length;j++)assert.ok(group[j].evaluation.accepted<=group[j-1].evaluation.accepted);
 }
 assert.ok(r.frontier.length>0);
 assert.deepEqual(runSemanticSelectiveExperiment(),r);
});
test("CLI requires exact research-only flag and emits reproducible results",()=>{
 const script="scripts/experiment-ai-semantic-selective.mjs";
 const a=spawnSync(process.execPath,[script,"--synthetic-research-only"],{encoding:"utf8",maxBuffer:4_000_000});
 assert.equal(a.status,0,a.stderr);assert.deepEqual(JSON.parse(a.stdout),runSemanticSelectiveExperiment());
 for(const args of [[],["--test"],["--synthetic-research-only","extra"]]){
   const b=spawnSync(process.execPath,[script,...args],{encoding:"utf8"});
   assert.equal(b.status,2);assert.equal(b.stdout,"");
 }
});
