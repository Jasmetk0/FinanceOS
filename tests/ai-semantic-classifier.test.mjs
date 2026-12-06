import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {semanticFeatures,fitSemanticClassifier,createSemanticClassifier,evaluateSemanticClassifier} from "../training/semantic-classifier.mjs";
import {buildSemanticDiversityCorpus} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
import {runSemanticClassifierExperiment} from "../scripts/experiment-ai-semantic-classifier.mjs";
test("features retain words and subwords with deterministic Czech normalization",()=>{
 assert.deepEqual(semanticFeatures("Čisté vklady?","hybrid"),semanticFeatures("ciste vklady","hybrid"));
 assert.ok(semanticFeatures("Čisté vklady?","word").includes("b:ciste vklady"));
 assert.ok(semanticFeatures("Čisté vklady?","char").includes("c:vkl"));
 assert.throws(()=>semanticFeatures("x","unknown"));
});
test("actual fitting learns different class-conditional distributions and rejects test rows",()=>{
 const rows=[{split:"train",question:"jablko jablka",target:{operation:"fruit"}},{split:"train",question:"motor vozidlo",target:{operation:"vehicle"}}];
 const m=fitSemanticClassifier(rows,"hybrid"),predict=createSemanticClassifier(m);
 assert.equal(predict("jablko").candidate,"fruit");
 assert.equal(predict("motor").candidate,"vehicle");
 assert.equal(predict("99999999").candidate,"abstain");
 assert.equal(m.trainingRows,2);
 assert.throws(()=>fitSemanticClassifier([{...rows[0],split:"test"}],"word"));
 assert.throws(()=>evaluateSemanticClassifier(m,[{...rows[0],split:"test"}]));
});
test("all three fixed experiments fit 254 training rows and score only 72 validation rows",()=>{
 const r=runSemanticClassifierExperiment();
 assert.equal(r.trainingRows,254);assert.equal(r.validationRows,72);assert.equal(r.classes,34);
 assert.equal(r.testEvaluated,false);assert.equal(r.trainingApproved,false);assert.equal(r.selectedModel,null);
 assert.equal(r.researchTrainingPerformed,true);assert.equal(r.deployable,false);
 assert.equal(r.datasetSha256,"c6313cbf19134d74d4ddb6ed56f7c5d848b962cd3d669716f229373773bd1785");
 const validation=buildSemanticDiversityCorpus().filter(x=>x.split==="validation");
 assert.deepEqual(r.experiments.map(x=>x.kind),["word","char","hybrid"]);
 for(const e of r.experiments){
  assert.match(e.modelSha256,/^[a-f0-9]{64}$/);assert.ok(e.vocabularySize>0);
  assert.deepEqual(e.evaluation.observations.map(x=>x.id),validation.map(x=>x.id));
  assert.equal(e.evaluation.total,72);
  assert.equal(e.evaluation.perClass.length,34);
  assert.ok(e.evaluation.correct<=72&&e.evaluation.top3Correct>=e.evaluation.correct);
  assert.ok(e.evaluation.unsafeCandidates<=6);
  assert.ok(e.evaluation.macroF1>=0&&e.evaluation.macroF1<=1);
 }
 assert.deepEqual(runSemanticClassifierExperiment(),r);
});
test("CLI requires research-only flag and emits a reproducible report",()=>{
 const script="scripts/experiment-ai-semantic-classifier.mjs";
 const good=spawnSync(process.execPath,[script,"--synthetic-research-only"],{encoding:"utf8"});
 assert.equal(good.status,0,good.stderr);assert.deepEqual(JSON.parse(good.stdout),runSemanticClassifierExperiment());
 for(const args of [[],["--test"],["--synthetic-research-only","extra"]]){
  const bad=spawnSync(process.execPath,[script,...args],{encoding:"utf8"});assert.equal(bad.status,2);assert.equal(bad.stdout,"");
 }
});
