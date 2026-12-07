import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {randomBytes} from "node:crypto";
import {emptyPersonalProfile,parsePersonalProfile,hasPersonalContext,parsePersonalProfileState} from "../lib/shared/ai-personal-profile.ts";
import {createEncryptedProfileStore,ProfileRevisionConflict} from "../lib/server/encrypted-profile-store.ts";
import {encryptCredentialEnvelope,decryptCredentialEnvelope,parseCredentialEnvelope} from "../lib/server/credential-envelope.ts";
import {buildSimulationAnalysis} from "../lib/shared/ai-simulation-evidence.ts";
import {buildLocalQuestionHandoff} from "../lib/shared/local-analysis.ts";
import {approvedModelHandoff,createModelApprovalRegistry} from "../lib/server/model-approval.ts";
const profile={...emptyPersonalProfile(),monthlyInvestmentCzk:5000,horizonYears:20,maxDrawdownPct:40,responseStyle:"detailed",strategy:"PRIVATE_STRATEGY"};
test("personal profile is explicitly declared, strictly bounded and has no implicit financial defaults",()=>{
 const empty=emptyPersonalProfile();
 assert.deepEqual(parsePersonalProfile(empty),empty);assert.equal(hasPersonalContext(empty),false);
 assert.deepEqual(parsePersonalProfile(profile),profile);assert.equal(hasPersonalContext(profile),true);
 assert.equal(hasPersonalContext({...empty,monthlyInvestmentCzk:0}),true);
 for(const p of [{extra:1},{monthlyInvestmentCzk:-1},{horizonYears:3.5},{maxDrawdownPct:101},{strategy:"a\nb"},{strategy:"a".repeat(301)},{responseStyle:"unknown"},{targetMonthlyIncomeRealCzk:"0"}])assert.equal(parsePersonalProfile({...profile,...p}),null);
 assert.deepEqual(parsePersonalProfileState({revision:null,profile}),{revision:null,profile});
 assert.equal(parsePersonalProfileState({revision:"bad",profile}),null);
});
test("preferences never change deterministic evidence or simulation inputs; exact consent binds optional snapshot",()=>{
 const inputs={initialCzk:100000,monthlyContributionCzk:1000,years:10,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0,withdrawalRatePct:3,targetMonthlyIncomeCzk:500};
 const report=buildSimulationAnalysis(inputs),model="local:1",date="2026-12-03T10:00:00Z";
 const plain=buildLocalQuestionHandoff(report,"simulation",date,"Kolik budu mít?",undefined,inputs);
 const withProfile=buildLocalQuestionHandoff(report,"simulation",date,"Kolik budu mít?",undefined,inputs,profile);
 assert.deepEqual(withProfile.preferences,{status:"user-declared-context",profile});
 assert.deepEqual(withProfile.evidence,plain.evidence);assert.deepEqual(withProfile.simulation,plain.simulation);
 assert.equal(plain.preferences,undefined);assert.equal(buildLocalQuestionHandoff(report,"simulation",date,undefined,undefined,inputs,profile),null);
 assert.equal(buildLocalQuestionHandoff(report,"simulation",date,"Otázka",undefined,inputs,emptyPersonalProfile()),null);
 const body={model,confirmed:true,handoff:JSON.stringify(withProfile,null,2)};
 assert.deepEqual(approvedModelHandoff(body,model,report),withProfile);
 const forged={...withProfile,preferences:{...withProfile.preferences,status:"verified"}};
 assert.equal(approvedModelHandoff({...body,handoff:JSON.stringify(forged,null,2)},model,report),null);
 const changed=buildLocalQuestionHandoff(report,"simulation",date,"Kolik budu mít?",undefined,inputs,{...profile,horizonYears:30});
 const registry=createModelApprovalRegistry(()=>1000),grant=registry.issue(model,body.handoff);
 assert.equal(registry.consume(grant.token,model,JSON.stringify(changed,null,2)),false);
 assert.equal(registry.consume(grant.token,model,body.handoff),false);
});
test("separate encrypted profile has bounded revisioned persistence and rejects corruption",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"financeos-personal-"));
 try{
   const file=path.join(dir,"personal.enc"),key=randomBytes(32);
   const codec={encrypt:v=>encryptCredentialEnvelope(v,key),decrypt:v=>decryptCredentialEnvelope(parseCredentialEnvelope(v),key)};
   const make=()=>createEncryptedProfileStore(file,codec,parsePersonalProfile,emptyPersonalProfile,16384);
   const store=make();assert.deepEqual(store.read(),{revision:null,value:emptyPersonalProfile()});
   const saved=store.save(null,profile);assert.deepEqual(make().read(),saved);
   assert.ok(!fs.readFileSync(file,"utf8").includes("PRIVATE_STRATEGY"));
   assert.throws(()=>store.save(null,profile),ProfileRevisionConflict);
   assert.throws(()=>store.clear(null),ProfileRevisionConflict);
   assert.equal(store.clear(saved.revision).revision,null);
   assert.equal(fs.existsSync(file),false);
   fs.writeFileSync(file,"bad");assert.throws(()=>store.save(null,profile));assert.equal(fs.readFileSync(file,"utf8"),"bad");
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
