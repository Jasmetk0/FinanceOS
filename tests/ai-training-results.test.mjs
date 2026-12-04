import test from "node:test";
import assert from "node:assert/strict";
import {parseTrainingResult,comparableTrainingLoss,trainingLossSummary} from "../lib/shared/ai-training-results.ts";
const hash="a".repeat(64),metrics={syntheticOnly:true,trainableParameters:128,totalParameters:10000,validationLossBefore:4,epochs:[{epoch:1,trainLoss:3.5,validationLoss:3.8},{epoch:2,trainLoss:3.1,validationLoss:4.1}],versions:{torch:"2.9.1+cpu",transformers:"4.57.6",peft:"0.18.0"}};
const raw={...metrics,schema:"financeos-lora-run-v1",runKind:"reviewed-corpus",dataset:{schema:"financeos-synthetic-training-v4",syntheticOnly:true,train:{count:128,sha256:hash},validation:{count:28,sha256:"b".repeat(64)}},review:{datasetHash:hash,passed:156,failed:0,pending:0,allExamplesMarkedPass:true,reviewAuthenticity:"unverified"},adapterSha256:"c".repeat(64),baseModelType:"llama",baseFiles:[{name:"model.safetensors",sha256:hash},{name:"config.json",sha256:hash}],configuration:{device:"cpu",method:"lora",dtype:"float32",epochs:2,rank:8,learningRate:0.0001,seed:42,contextLimit:4096,targetModules:["q_proj","v_proj"],quantization:null},hardware:{device:"cpu",method:"lora",dtype:"float32",torch:"2.9.1+cpu"}};
const smoke={...metrics,schema:"financeos-lora-smoke-result-v1",randomTinyModel:true,deployable:false,semanticQualityMeasured:false,trainRows:2,validationRows:1,baseFilesUnchanged:true,adapterReloadMatches:true,disabledAdapterMatchesBase:true,changedAdapterTensors:2,frozenTensorsUnchanged:10,maxLogitDifference:0.0001};
test("training results separate smoke and reviewed reports; preserve best epoch and final degradation",()=>{
 const a=parseTrainingResult(raw),b=parseTrainingResult(smoke);
 assert.equal(a.kind,"reviewed");assert.equal(b.kind,"smoke");assert.equal(comparableTrainingLoss(a,b),false);
 assert.equal(trainingLossSummary(a).bestEpoch,1);assert.equal(trainingLossSummary(a).final,4.1);assert.ok(trainingLossSummary(a).change>0);
 assert.equal(trainingLossSummary(parseTrainingResult({...raw,validationLossBefore:1})).bestEpoch,0);
 assert.equal(comparableTrainingLoss(a,parseTrainingResult({...raw,baseFiles:[...raw.baseFiles].reverse(),adapterSha256:"d".repeat(64)})),true);
 assert.equal(comparableTrainingLoss(a,parseTrainingResult({...raw,configuration:{...raw.configuration,contextLimit:2048}})),false);
 assert.equal(comparableTrainingLoss(a,parseTrainingResult({...raw,review:{...raw.review,datasetHash:"e".repeat(64)}})),false);
});
test("reject incomplete, impossible and mismatched imported reports",()=>{
 for(const bad of [{...raw,epochs:[]},{...raw,epochs:[{epoch:2,trainLoss:0,validationLoss:0}]},{...raw,validationLossBefore:NaN},{...raw,trainableParameters:10000},{...raw,review:{...raw.review,passed:155}},{...raw,baseFiles:[{name:"../model.safetensors",sha256:hash}]},{...raw,hardware:{...raw.hardware,device:"cuda"}},{...raw,configuration:{...raw.configuration,method:"qlora"}},{...smoke,deployable:true},{...smoke,adapterReloadMatches:false}])assert.throws(()=>parseTrainingResult(bad));
});
