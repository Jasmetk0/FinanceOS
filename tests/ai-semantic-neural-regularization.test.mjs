import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fitSemanticNeural,semanticNeuralDiagnostics,createSemanticNeuralPredictor} from "../training/semantic-neural.mjs";
import {neuralRegularizationConfigs,runSemanticNeuralRegularization} from "../scripts/experiment-ai-semantic-neural-regularization.mjs";
import {buildSemanticDiversityCorpus} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
const toy=[
 {split:"train",question:"jablko ovoce",target:{operation:"fruit"}},
 {split:"train",question:"jablka ovoce",target:{operation:"fruit"}},
 {split:"train",question:"motor vozidlo",target:{operation:"vehicle"}},
 {split:"train",question:"motory vozidlo",target:{operation:"vehicle"}}
];
const cfg={kind:"hybrid",hidden:8,epochs:50,learningRate:.15,seed:42};
test("input masking is opt-in, deterministic, and preserves the original no-mask training",()=>{
 const a=fitSemanticNeural(toy,cfg),b=fitSemanticNeural(toy,{...cfg,featureDropout:0});
 assert.deepEqual(a,b);
 const c=fitSemanticNeural(toy,{...cfg,featureDropout:.25});
 assert.deepEqual(c,fitSemanticNeural(toy,{...cfg,featureDropout:.25}));
 assert.notDeepEqual(c.model.w1,a.model.w1);
 assert.ok(c.training.finalLoss<c.training.initialLoss);
 assert.equal(c.training.parameterCount,a.training.parameterCount);
 assert.deepEqual(c.model.features,a.model.features);
 for(const featureDropout of [-.01,.51,NaN,Infinity,".25",null])assert.throws(()=>fitSemanticNeural(toy,{...cfg,featureDropout}));
});
test("diagnostics evaluate full unmasked rows and exclude test data",()=>{
 const {model,training}=fitSemanticNeural(toy,{...cfg,featureDropout:.25});
 const r=semanticNeuralDiagnostics(model,toy,"train");
 assert.equal(r.rows,4);assert.equal(r.crossEntropy,training.finalLoss);
 const v=toy.map(r=>({...r,split:"validation"}));
 assert.equal(semanticNeuralDiagnostics(model,v,"validation").crossEntropy,r.crossEntropy);
 assert.throws(()=>semanticNeuralDiagnostics(model,v,"train"));
 assert.throws(()=>semanticNeuralDiagnostics(model,v.map(r=>({...r,split:"test"})),"test"));
 assert.throws(()=>semanticNeuralDiagnostics(model,[],"train"));
 assert.throws(()=>semanticNeuralDiagnostics(model,[{...v[0],target:{operation:"other"}}],"validation"));
 const predict=createSemanticNeuralPredictor(model);
 assert.equal(predict("99999999").candidate,"abstain");
 const unknown=semanticNeuralDiagnostics(model,[{...v[0],question:"99999999"}],"validation");
 assert.equal(unknown.unknownFeatureRows,1);assert.equal(unknown.correct,0);
 assert.ok(Number.isFinite(unknown.crossEntropy));
});
test("fixed ten-run experiment compares identical development rows with no test inference",()=>{
 const r=runSemanticNeuralRegularization(),configs=neuralRegularizationConfigs();
 assert.equal(configs.length,10);
 assert.equal(r.datasetSha256,"c6313cbf19134d74d4ddb6ed56f7c5d848b962cd3d669716f229373773bd1785");
 assert.equal(r.trainingRows,254);assert.equal(r.validationRows,72);assert.equal(r.testEvaluated,false);
 assert.equal(r.selectedModel,null);assert.equal(r.trainingApproved,false);assert.equal(r.deployable,false);
 assert.deepEqual(r.experiments.map(({id,config})=>({id,config})),configs);
 const validationIds=buildSemanticDiversityCorpus().filter(x=>x.split==="validation").map(x=>x.id);
 const map=new Map(r.experiments.map(e=>[e.id,e]));
 for(const e of r.experiments){
   assert.match(e.modelSha256,/^[a-f0-9]{64}$/);
   assert.equal(e.training.history.length,e.config.epochs);
   assert.equal(e.trainDiagnostics.rows,254);assert.equal(e.validationDiagnostics.rows,72);
   assert.equal(e.trainDiagnostics.crossEntropy,e.training.finalLoss);
   assert.equal(e.validationDiagnostics.correct,e.evaluation.correct);
   assert.deepEqual(e.evaluation.observations.map(o=>o.id),validationIds);
   assert.ok(Number.isFinite(e.gap.crossEntropy));assert.ok(Number.isFinite(e.gap.accuracy));
   assert.ok(e.training.finalLoss<e.training.initialLoss);
 }
 for(const kind of ["char","hybrid"]){
   const b=map.get(kind+"-baseline");
   assert.equal(b.evaluation.correct,55);
   assert.equal(b.evaluation.top3Correct,kind==="char"?66:67);
   assert.equal(b.evaluation.unsafeCandidates,1);
   assert.equal(b.training.parameterCount,kind==="char"?171778:245378);
   assert.notEqual(b.modelSha256,map.get(kind+"-mask").modelSha256);
   assert.notEqual(b.modelSha256,map.get(kind+"-baseline-repeat").modelSha256);
 }
 assert.equal(r.contrasts.length,10);
 for(const c of r.contrasts){
   const a=map.get(c.before),b=map.get(c.after);
   assert.equal(c.correctDelta,b.evaluation.correct-a.evaluation.correct);
   assert.equal(c.unsupportedDelta,b.evaluation.unsafeCandidates-a.evaluation.unsafeCandidates);
   assert.equal(c.validationLossDelta,b.validationDiagnostics.crossEntropy-a.validationDiagnostics.crossEntropy);
   assert.equal(c.accuracyGapDelta,b.gap.accuracy-a.gap.accuracy);
 }
});
test("CLI refuses nonresearch invocations",()=>{
 for(const args of [[],["--test"],["--synthetic-research-only","extra"]]){
   const r=spawnSync(process.execPath,["scripts/experiment-ai-semantic-neural-regularization.mjs",...args],{encoding:"utf8"});
   assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
