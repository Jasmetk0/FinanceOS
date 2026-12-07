import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fitSemanticNeural,createSemanticNeuralPredictor,evaluateSemanticNeural} from "../training/semantic-neural.mjs";
import {runSemanticNeuralExperiment,neuralExperimentConfigs} from "../scripts/experiment-ai-semantic-neural.mjs";
import {buildSemanticDiversityCorpus} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
const toy=[
 {split:"train",question:"jablko ovoce",target:{operation:"fruit"}},
 {split:"train",question:"jablka ovoce",target:{operation:"fruit"}},
 {split:"train",question:"motor vozidlo",target:{operation:"vehicle"}},
 {split:"train",question:"motory vozidlo",target:{operation:"vehicle"}}
];
const cfg={kind:"hybrid",hidden:8,epochs:100,learningRate:.15,seed:42};
test("backpropagation learns a separable toy task, reduces loss and is reproducible",()=>{
 const a=fitSemanticNeural(toy,cfg),b=fitSemanticNeural(toy,cfg);
 assert.deepEqual(a,b);
 assert.ok(a.training.finalLoss<a.training.initialLoss*.5);
 assert.equal(a.training.history.length,100);
 assert.ok(a.training.history.every(e=>Number.isFinite(e.loss)));
 const p=createSemanticNeuralPredictor(a.model);
 assert.equal(p("jablko ovoce").candidate,"fruit");
 assert.equal(p("motor vozidlo").candidate,"vehicle");
 assert.equal(p("999999999").candidate,"abstain");
 assert.equal(a.training.parameterCount,a.model.features.length*8+8+8*2+2);
 assert.equal(a.training.validationUsedForTraining,false);
});
test("reject nontraining rows and invalid training configurations",()=>{
 assert.throws(()=>fitSemanticNeural([{...toy[0],split:"test"},toy[2]],cfg));
 for(const patch of [{hidden:0},{epochs:151},{learningRate:NaN},{seed:-1},{kind:"unknown"}]){
   assert.throws(()=>fitSemanticNeural(toy,{...cfg,...patch}));
 }
 const {model}=fitSemanticNeural(toy,{...cfg,epochs:1});
 assert.throws(()=>evaluateSemanticNeural(model,[{...toy[0],split:"test"}]));
});
test("three fixed neural baselines train from scratch and evaluate the frozen development validation inventory",()=>{
 const r=runSemanticNeuralExperiment();
 assert.equal(r.datasetSha256,"c6313cbf19134d74d4ddb6ed56f7c5d848b962cd3d669716f229373773bd1785");
 assert.equal(r.trainingRows,254);assert.equal(r.validationRows,72);assert.equal(r.classes,34);
 assert.equal(r.testEvaluated,false);assert.equal(r.selectedModel,null);assert.equal(r.deployable,false);
 assert.equal(r.trainingApproved,false);assert.equal(r.researchTrainingPerformed,true);
 assert.deepEqual(r.experiments.map(e=>e.config),neuralExperimentConfigs());
 const ids=buildSemanticDiversityCorpus().filter(x=>x.split==="validation").map(x=>x.id);
 for(const e of r.experiments){
   assert.match(e.modelSha256,/^[a-f0-9]{64}$/);
   assert.equal(e.training.parameterCount,e.vocabularySize*32+32+32*34+34);
   assert.equal(e.training.rows,254);assert.equal(e.training.history.length,60);
   assert.ok(e.training.finalLoss<e.training.initialLoss);
   assert.equal(e.evaluation.total,72);
   assert.deepEqual(e.evaluation.observations.map(o=>o.id),ids);
   assert.equal(e.evaluation.perClass.length,34);
   assert.ok(e.evaluation.top3Correct>=e.evaluation.correct);
   assert.ok(e.evaluation.unsafeCandidates<=6);
   assert.ok(e.evaluation.macroF1>=0&&e.evaluation.macroF1<=1);
 }
});
test("CLI rejects non-research invocations",()=>{
 for(const args of [[],["--test"],["--synthetic-research-only","extra"]]){
  const r=spawnSync(process.execPath,["scripts/experiment-ai-semantic-neural.mjs",...args],{encoding:"utf8"});
  assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
