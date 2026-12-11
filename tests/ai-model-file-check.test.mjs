import test from "node:test";
import assert from "node:assert/strict";
import {inspectModelFileCheck} from "../lib/shared/ai-model-file-check.ts";
const h="a".repeat(64),report={schema:"financeos-lora-run-v1",runKind:"reviewed-corpus",syntheticOnly:true,trainableParameters:128,totalParameters:10000,validationLossBefore:4,epochs:[{epoch:1,trainLoss:3.5,validationLoss:3.8}],versions:{torch:"2.9.1+cpu",transformers:"4.57.6",peft:"0.18.0"},dataset:{schema:"financeos-synthetic-training-v4",syntheticOnly:true,train:{count:128,sha256:h},validation:{count:28,sha256:h}},review:{datasetHash:h,passed:156,failed:0,pending:0,allExamplesMarkedPass:true,reviewAuthenticity:"unverified"},adapterSha256:"b".repeat(64),adapterConfigSha256:"c".repeat(64),baseModelType:"llama",baseFiles:[{name:"model.safetensors",sha256:h},{name:"config.json",sha256:h}],configuration:{device:"cpu",method:"lora",dtype:"float32",epochs:1,rank:8,learningRate:0.0001,seed:42,contextLimit:4096,targetModules:["q_proj","v_proj"],quantization:null},hardware:{device:"cpu",method:"lora",dtype:"float32",torch:"2.9.1+cpu"}};
const raw={schema:"financeos-model-file-check-v1",trainingReport:report,observedBaseFiles:[...report.baseFiles].reverse(),observedAdapterSha256:report.adapterSha256,observedAdapterConfigSha256:report.adapterConfigSha256,configMatch:"matched",modelLoaded:false,deployable:false};
test("import binds exact report and separate config identity without authentication",()=>{
 const r=inspectModelFileCheck(raw,report);
 assert.equal(r.configMatch,"matched");assert.equal(r.baseFileCount,2);assert.equal(r.authenticated,false);assert.equal(r.deployable,false);
 const legacy={...report};delete legacy.adapterConfigSha256;
 assert.equal(inspectModelFileCheck({...raw,trainingReport:legacy,configMatch:"legacy-unbound"},legacy).configMatch,"legacy-unbound");
 for(const bad of [{...raw,trainingReport:{...report,validationLossBefore:3}},{...raw,observedBaseFiles:[report.baseFiles[0],report.baseFiles[0]]},{...raw,observedAdapterSha256:h},{...raw,observedAdapterConfigSha256:h},{...raw,configMatch:"legacy-unbound"},{...raw,deployable:true},{...raw,extra:true}])assert.throws(()=>inspectModelFileCheck(bad,report));
});
