import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createLocalFinancialAssistantHost,createLocalSemanticRuntimeHost} from "../scripts/local-ai-semantic-runtime-host.mjs";
import {createFinancialAnswerSession} from "../lib/shared/ai-financial-conversation-answer.ts";
import {exportSemanticRuntimePackage} from "../scripts/export-ai-semantic-runtime-package.mjs";
import {convertSemanticRuntimeToBinary} from "../training/semantic-runtime-binary.mjs";
import {advisoryChallengeCases,advisoryEvidenceCases,REFERENCE_DATE as date} from "../scripts/build-ai-semantic-advisory-challenge.mjs";
const unclear="Mám na mysli to číslo.";
function assertDeterministicOnly(host,unavailable){
 const s=host.createSession(),baseline=createFinancialAnswerSession();
 const before=s.snapshot(),a=s.suggest(unclear,date);
 assert.equal(a.advice.status,"abstain");
 assert.equal(a.advisoryModelConsulted,false);assert.equal(a.modelUnavailable,unavailable);
 assert.equal(a.advice.text,null);assert.equal(a.executionAuthorized,false);
 assert.deepEqual(s.snapshot(),before);
 for(const c of advisoryEvidenceCases()){
   s.reset();baseline.reset();
   const b=s.snapshot(),p=s.plan(c.question,date),q=baseline.plan(c.question,date);
   assert.deepEqual(p,q,c.id);
   const suggestion=s.suggest(c.question,date);
   assert.equal(suggestion.advice.status,"suppressed",c.id);
   assert.equal(suggestion.modelUnavailable,false,c.id);
   assert.equal(suggestion.advisoryModelConsulted,false,c.id);
   assert.deepEqual(s.snapshot(),b);
   assert.deepEqual(s.submit(c.question,date,p.revision,c.input),baseline.submit(c.question,date,q.revision,c.input),c.id);
 }
}
test("default-disabled host does not read package settings and preserves deterministic answers",()=>{
 const host=createLocalFinancialAssistantHost({enabled:false,get packagePath(){throw Error("unexpected path access");},get transport(){throw Error("unexpected transport access");}});
 assert.deepEqual(host.metadata,{schema:"financeos-local-financial-assistant-host-v1",status:"disabled",transport:null,runtime:null,
   researchOnly:true,retrainingPerformed:false,productionIntegrated:false,executionAuthorized:false,deployable:false});
 assert.ok(Object.isFrozen(host.metadata));assert.equal(createLocalFinancialAssistantHost().metadata.status,"disabled");
 assertDeterministicOnly(host,false);
});
test("invalid configuration is rejected and unavailable packages never interrupt deterministic operation",()=>{
 for(const config of [null,[],{}, {enabled:"true"},{enabled:true},{enabled:true,packagePath:" "},{enabled:true,packagePath:"x",transport:"auto"}])
   assert.throws(()=>createLocalFinancialAssistantHost(config));
 const dir=mkdtempSync(join(tmpdir(),"local-ai-unavailable-"));
 try{
   const path=join(dir,"missing.f64.gz");
   for(const present of [false,true]){
     if(present)writeFileSync(path,"corrupt");
     const host=createLocalFinancialAssistantHost({enabled:true,packagePath:path});
     assert.equal(host.metadata.status,"unavailable");
     assert.equal(host.metadata.transport,"binary");assert.equal(host.metadata.runtime,null);
     assert.ok(!JSON.stringify(host.metadata).includes(path));
     assertDeterministicOnly(host,true);
   }
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("explicit JSON and preferred binary research hosts reproduce all language and evidence outcomes",()=>{
 const dir=mkdtempSync(join(tmpdir(),"local-ai-transport-"));
 try{
   const json=join(dir,"model.json.gz"),binary=join(dir,"model.f64.gz");
   const source=exportSemanticRuntimePackage().compressed;
   const converted=convertSemanticRuntimeToBinary(source).compressed;
   writeFileSync(json,source);writeFileSync(binary,converted);
   const a=createLocalFinancialAssistantHost({enabled:true,packagePath:json,transport:"json"});
   const b=createLocalFinancialAssistantHost({enabled:true,packagePath:binary});
   const legacy=createLocalSemanticRuntimeHost(json);
   assert.equal(a.metadata.status,"ready");assert.equal(a.metadata.transport,"json");
   assert.equal(b.metadata.status,"ready");assert.equal(b.metadata.transport,"binary");
   assert.equal(b.metadata.runtime.transport,"binary-f64-le-v1");
   assert.equal(b.metadata.runtime.modelIdentitiesVerified,true);assert.equal(b.metadata.runtime.retrainingPerformed,false);
   assert.equal(legacy.metadata.compressedSha256,a.metadata.runtime.compressedSha256);
   assert.equal(createLocalFinancialAssistantHost({enabled:true,packagePath:json}).metadata.status,"unavailable");
   assert.equal(createLocalFinancialAssistantHost({enabled:true,packagePath:binary,transport:"json"}).metadata.status,"unavailable");
   assert.throws(()=>createLocalSemanticRuntimeHost(json,"binary"));
   assert.throws(()=>createLocalSemanticRuntimeHost(binary));
   // Already loaded sessions must not reopen paths or switch formats.
   rmSync(json);rmSync(binary);
   const s=a.createSession(),t=b.createSession(),other=b.createSession(),old=legacy.createSession();
   for(const c of [...advisoryChallengeCases(),...advisoryEvidenceCases()]){
     s.reset();t.reset();old.reset();
     const revision=s.snapshot().revision;
     const advice=s.suggest(c.question,date);
     assert.deepEqual(t.suggest(c.question,date),advice,c.id);
     assert.deepEqual(old.suggest(c.question,date),advice,c.id);
     assert.equal(t.snapshot().revision,revision);
     const x=s.submit(c.question,date,revision,c.input??null);
     assert.deepEqual(t.submit(c.question,date,revision,c.input??null),x,c.id);
     assert.deepEqual(old.submit(c.question,date,revision,c.input??null),x,c.id);
   }
   assert.equal(other.snapshot().revision,0);assert.equal(other.snapshot().anchor,null);
   assert.equal(other.plan("A čisté vklady?",date).proposal.status,"clarify");
 }finally{rmSync(dir,{recursive:true,force:true});}
});
