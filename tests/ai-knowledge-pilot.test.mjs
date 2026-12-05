import test from "node:test";
import assert from "node:assert/strict";
import {fixture,sample,render,FIELDS,FAMILIES} from "../scripts/build-ai-knowledge-pilot.mjs";
const splitPrompt=row=>row.messages[0].content.split("\nPodklady:\n")[1].split("\nOtázka: ");
test("matched representation preserves all data and targets",()=>{
 const a=fixture("text"),b=fixture("structured");
 for(const [split,count] of [["train",32],["validation",8],["evaluation",16]]){
   assert.equal(a[split].length,count);
   assert.equal(b[split].length,count);
   for(const [i,pair] of a[split].entries()){
     const other=b[split][i];
     assert.deepEqual(pair.meta,other.meta);
     assert.deepEqual(pair.row.messages[1],other.row.messages[1]);
     const [text,question]=splitPrompt(pair.row);
     const [json,otherQuestion]=splitPrompt(other.row);
     const decoded=JSON.parse(json);
     assert.equal(question,otherQuestion);
     assert.deepEqual(decoded.fields,FIELDS);
     assert.equal(text,decoded.facts.map(row=>FIELDS.map((key,j)=>key+"="+JSON.stringify(row[j])).join("; ")).join("\n"));
     assert.notEqual(pair.row.messages[0].content,other.row.messages[0].content);
   }
 }
 assert.deepEqual(a,fixture("text"));
 assert.equal(a.evaluation.filter(p=>p.meta.missingValue).length,5);
 assert.equal(new Set(Object.values(a).flat().map(p=>p.row.messages[0].content)).size,56);
 assert.throws(()=>fixture("unknown"));
});
test("expected values and missing states are supported by actual canonical facts",()=>{
 for(let index=0;index<14;index++)for(const family of FAMILIES){
   const s=sample(family,index,index>=10?"evaluation":"train");
   const required=s.requiredMetricIds.map(id=>s.facts.find(f=>f.id===id));
   assert.ok(required.every(Boolean));
   assert.deepEqual(s.expected.evidenceIds,[...new Set(required.map(f=>f.findingId))]);
   assert.deepEqual(s.expectedNumbers,required.filter(f=>f.availability==="available").map(f=>Number(f.value)));
   if(s.missingValue)assert.ok(required.every(f=>f.availability==="unavailable"&&f.value===null));
   assert.ok(s.facts.every(f=>f.availability!=="unknown"));
   assert.ok(render(s,"structured").messages[0].content.includes("findingId"));
 }
});
