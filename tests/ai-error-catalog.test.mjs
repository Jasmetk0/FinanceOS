import test from "node:test";
import assert from "node:assert/strict";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {runSyntheticEvaluation} from "../lib/server/ai-evaluation.ts";
import {prepareStudioBundle} from "../lib/server/ai-evaluation-studio.ts";
import {buildErrorCatalog} from "../lib/server/ai-error-catalog.ts";
async function fixture(){
 let i=0;const cases=evaluationCases();
 const report=await runSyntheticEvaluation("local:1",async()=>{
   const c=cases[i++];if(i===2)return new Response("bad",{status:503});
   return Response.json({model:"local:1",done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary:"Fiktivní.",evidenceIds:c.handoff.evidence.map(e=>e.id)})}});
 });
 const {bundle}=prepareStudioBundle({action:"prepare",report,modelDigest:"a".repeat(64)});
 bundle.review.cases[0].verdict="critical-failure";return bundle;
}
const semantic={caseId:"risk-concentration",category:"incorrect-number",explanation:"Chybí správná koncentrace a omezení.",correctedSummary:"Největší pozice tvoří 40 % kladných evidovaných pozic. Ocenění je zastaralé; nejde o koncentraci emitentů.",confirmed:true};
const technical={caseId:"data-coverage",category:"transport",explanation:"Nebyla dostupná platná odpověď.",correctedSummary:null,confirmed:false};
test("diagnostics are bound to exact reviewed failure and never training eligible",async()=>{
 const bundle=await fixture(),input={bundle,notes:[technical,semantic]};
 const before=JSON.stringify(bundle),catalog=buildErrorCatalog(input);
 assert.equal(catalog.trainingEligible,false);assert.equal(catalog.purpose,"diagnostics-only");
 assert.deepEqual(catalog.counts,{documented:2,confirmed:1,technical:1});
 assert.equal(catalog.source.reportHash,bundle.review.reportHash);
 assert.equal(catalog.entries[0].caseId,semantic.caseId);
 assert.equal(catalog.entries[0].correctionStatus,"human-confirmed-unverified");
 assert.ok(catalog.entries.every(e=>e.trainingEligible===false));
 assert.equal(catalog.entries[1].correctedSummary,null);
 assert.deepEqual(catalog,buildErrorCatalog(input));assert.equal(JSON.stringify(bundle),before);
});
test("reject nonfailure, duplicate, invalid category, controls, incorrect hash and incomplete confirmation",async()=>{
 const bundle=await fixture();
 for(const notes of [[semantic,semantic],[{...semantic,caseId:"performance-incomplete"}],[{...semantic,category:"transport"}],[{...technical,correctedSummary:"x"}],[{...technical,confirmed:true}],[{...semantic,explanation:"bad\u0000"}],[{...semantic,correctedSummary:null}],[{...semantic,correctedSummary:"Chybí."}],[{...semantic,trainingEligible:true}]])assert.throws(()=>buildErrorCatalog({bundle,notes}));
 assert.throws(()=>buildErrorCatalog({bundle:{...bundle,review:{...bundle.review,reportHash:"bad"}},notes:[semantic]}));
 const draft=buildErrorCatalog({bundle,notes:[{...semantic,correctedSummary:"Chybí.",confirmed:false}]});
 assert.equal(draft.entries[0].correctionStatus,"draft");
 assert.equal(draft.entries[0].markers[0].present,false);
 bundle.review.cases[0].verdict="pass";
 assert.throws(()=>buildErrorCatalog({bundle,notes:[semantic]}));
});
