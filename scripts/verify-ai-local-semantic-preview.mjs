// Actual package smoke, independent of Next.js and without any fitting.
// Run unchanged on Linux and Windows with the SAME exported binary.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createLocalSemanticPreviewService} from "../lib/server/ai-local-semantic-preview.mjs";
import {advisoryChallengeCases,advisoryEvidenceCases,REFERENCE_DATE} from "./build-ai-semantic-advisory-challenge.mjs";
import {readSemanticRuntimeBytes} from "./load-ai-semantic-runtime-package.mjs";
export async function verifyLocalSemanticPreview(path){
 const env={FINANCEOS_SEMANTIC_ADVICE_ENABLED:"1",FINANCEOS_SEMANTIC_ADVICE_PACKAGE:resolve(path)};
 const handle=createLocalSemanticPreviewService({env,clock:()=>new Date(REFERENCE_DATE+"T12:00:00Z")});
 const cases=[...advisoryChallengeCases(),...advisoryEvidenceCases().map(c=>({...c,kind:"evidence"}))];
 const observations=[];
 for(const c of cases){
   const req=new Request("http://127.0.0.1:3000/api/analyst/semantic-preview",{method:"POST",
     headers:{host:"127.0.0.1:3000",origin:"http://127.0.0.1:3000","sec-fetch-site":"same-origin","content-type":"application/json"},
     body:JSON.stringify({question:c.question,confirmed:true})});
   const res=await handle(req),body=await res.json();
   assert.equal(res.status,200,c.id);assert.equal(body.executionAuthorized,false,c.id);
   assert.equal(body.financialDataFetched,false,c.id);assert.equal(body.contextStored,false,c.id);
   assert.notEqual(body.status,"unavailable",c.id);
   if(c.kind==="protected"||c.kind==="evidence")assert.equal(body.status,"suppressed",c.id);
   observations.push({id:c.id,body});
 }
 const suggestions=observations.filter(o=>o.body.advice.status==="suggestion");
 const useful=suggestions.filter(o=>o.body.advice.candidate===cases.find(c=>c.id===o.id).expected).length;
 assert.equal(suggestions.length,8);assert.equal(useful,7);
 return {schema:"financeos-local-semantic-preview-smoke-v1",packageSha256:createHash("sha256").update(readSemanticRuntimeBytes(path)).digest("hex"),
   responseSha256:createHash("sha256").update(JSON.stringify(observations)).digest("hex"),
   cases:cases.length,suggestions:suggestions.length,useful,misleading:suggestions.length-useful,
   suppressed:observations.filter(o=>o.body.status==="suppressed").length,
   retrainingPerformed:false,consumedTestInference:false,productionIntegrated:false,deployable:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,path,...rest]=process.argv.slice(2);
 if(flag!=="--verify-research-preview"||!path||rest.length){
   console.error("Usage: node scripts/verify-ai-local-semantic-preview.mjs --verify-research-preview package.f64.gz");process.exitCode=2;
 }else console.log(JSON.stringify(await verifyLocalSemanticPreview(path),null,2));
}
