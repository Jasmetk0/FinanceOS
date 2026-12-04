import test from "node:test";
import assert from "node:assert/strict";
import {createTrainingPlan,defaultTrainingOptions,parseTrainingPlan,inspectPlanPreflight} from "../lib/shared/ai-training-plan.ts";
const hash="a".repeat(64),options=defaultTrainingOptions(),plan=createTrainingPlan(hash,options);
test("bounded plan and explicit CUDA-only options",()=>{
 assert.deepEqual(parseTrainingPlan(JSON.parse(JSON.stringify(plan))),plan);
 for(const patch of [{method:"qlora"},{dtype:"bfloat16"},{epochs:4},{rank:0},{seed:2**32},{maxLength:8193},{learningRate:NaN},{extra:true}])assert.throws(()=>createTrainingPlan(hash,{...options,...patch}));
 assert.equal(createTrainingPlan(hash,{...options,device:"cuda",method:"qlora",dtype:"bfloat16"}).options.method,"qlora");
 assert.throws(()=>createTrainingPlan("old",options));
});
test("preflight only projects bounded matching plan metrics",()=>{
 const split={count:2,minTokens:10,maxTokens:20,totalTokens:30,answerTokens:12};
 const raw={schema:"financeos-training-preflight-v1",plan,weightsLoaded:false,weightsModified:false,hardware:{device:"cpu",method:"lora",dtype:"float32"},review:{datasetHash:hash,allExamplesMarkedPass:false},readyByReview:false,splits:{train:split,validation:split},modelType:"llama",contextLimit:4096,baseWeightFileBytes:1024};
 const expected={train:2,validation:2};
 assert.equal(inspectPlanPreflight(raw,plan,expected).train.maxTokens,20);
 for(const patch of [{plan:{...plan,datasetHash:"b".repeat(64)}},{weightsModified:true},{contextLimit:9999},{readyByReview:true},{hardware:{...raw.hardware,device:"cuda"}},{splits:{train:{...split,answerTokens:31},validation:split}}])assert.throws(()=>inspectPlanPreflight({...raw,...patch},plan,expected));
});
