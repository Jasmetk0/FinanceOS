import test from "node:test";
import assert from "node:assert/strict";
import {buildModelGeneration} from "../lib/server/ai-model-registry.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
const hash="a".repeat(64),report={schema:"financeos-lora-run-v1",runKind:"reviewed-corpus",syntheticOnly:true,trainableParameters:128,totalParameters:10000,validationLossBefore:4,epochs:[{epoch:1,trainLoss:3.5,validationLoss:3.8}],versions:{torch:"2.9.1+cpu",transformers:"4.57.6",peft:"0.18.0"},dataset:{schema:"financeos-synthetic-training-v4",syntheticOnly:true,train:{count:128,sha256:hash},validation:{count:28,sha256:"b".repeat(64)}},review:{datasetHash:hash,passed:156,failed:0,pending:0,allExamplesMarkedPass:true,reviewAuthenticity:"unverified"},adapterSha256:"c".repeat(64),baseModelType:"llama",baseFiles:[{name:"model.safetensors",sha256:hash},{name:"config.json",sha256:hash}],configuration:{device:"cpu",method:"lora",dtype:"float32",epochs:1,rank:8,learningRate:0.0001,seed:42,contextLimit:4096,targetModules:["q_proj","v_proj"],quantization:null},hardware:{device:"cpu",method:"lora",dtype:"float32",torch:"2.9.1+cpu"}};
const raw={schema:"financeos-model-generation-v1",name:"Generation 1",trainingReport:report,benchmarkBundles:[],declaredRuntimeLink:false};
async function bundle(tag,modelDigest="d".repeat(64),variant="baseline"){
 let i=0;const cases=evaluationCases();
 const r=await runSyntheticEvaluation("local:1",async()=>{
   const c=cases[i++];
   return Response.json({model:"local:1",done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní "+tag+".",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 },undefined,variant);
 return prepareStudioBundle({action:"prepare",report:r,modelDigest}).bundle;
}
test("portable registry binds training identity and explicit unverified runtime evidence",async()=>{
 const initial=buildModelGeneration(raw);
 assert.equal(initial.summary.benchmark,null);assert.equal(initial.summary.deployable,false);
 const a=await bundle("A"),b=await bundle("B");
 const generation=buildModelGeneration({...raw,benchmarkBundles:[a,b],declaredRuntimeLink:true});
 assert.equal(generation.summary.benchmark.pending,80);assert.equal(generation.summary.benchmark.passRatePct,null);
 assert.equal(generation.summary.benchmark.linkStatus,"operator-declared-unverified");
 assert.notEqual(generation.summary.adapterSha256,generation.summary.benchmark.declaredDigest);
 assert.equal(generation.summary.weightsVerified,false);
 assert.deepEqual(buildModelGeneration(generation.source),generation);
 for(const x of [a,b])for(const c of x.review.cases)c.verdict="pass";
 b.review.cases[0].verdict="critical-failure";
 const reviewed=buildModelGeneration({...raw,benchmarkBundles:[a,b],declaredRuntimeLink:true});
 assert.equal(reviewed.summary.benchmark.critical,1);assert.equal(reviewed.summary.benchmark.worstPassRatePct,97.5);
 assert.equal(reviewed.summary.deployable,false);
});
test("reject smoke, duplicate reports, unknown digest, conflicting prompt and missing declaration",async()=>{
 const a=await bundle("A"),b=await bundle("B"),other=await bundle("C","e".repeat(64)),prompt=await bundle("D","d".repeat(64),"evidence-first");
 for(const patch of [{trainingReport:{...report,runKind:"synthetic-smoke"}},{name:"bad\nname"},{benchmarkBundles:[a,b]},{benchmarkBundles:[a],declaredRuntimeLink:true},{benchmarkBundles:[a,a],declaredRuntimeLink:true},{benchmarkBundles:[a,other],declaredRuntimeLink:true},{benchmarkBundles:[a,prompt],declaredRuntimeLink:true},{benchmarkBundles:[a,{...b,modelDigest:null}],declaredRuntimeLink:true},{deployable:true}])assert.throws(()=>buildModelGeneration({...raw,...patch}));
});
