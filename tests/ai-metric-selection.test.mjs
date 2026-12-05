import test from "node:test";
import assert from "node:assert/strict";
import {fixture,renderReplay} from "../scripts/build-ai-metric-selection-pilot.mjs";
import {parseMetricSelection,renderMetricSelection,METRIC_SELECTION_MARKER} from "../lib/shared/ai-metric-selection.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
const select=(ids)=>({summary:METRIC_SELECTION_MARKER,evidenceIds:ids});
const position=(value,quantity,pnl)=>buildPositionAnalysis("TEST",{assetCount:1,holdingCount:1,valueCount:value===null?0:1,valueCzk:value,quantityCount:quantity===null?0:1,quantity,pnlCount:pnl===null?0:1,pnlCzk:pnl}).findings;

test("selector rejects model amounts, free prose, unscoped or duplicate IDs",()=>{
 const allowed=["position-value","position-pnl"];
 for(const bad of [{...select(allowed),amount:900},{summary:"900 Kč",evidenceIds:allowed},select(["goal-capital"]),select(["position-value","position-value"]),select([]),select([1]),{summary:METRIC_SELECTION_MARKER,evidenceIds:allowed,value:100}]){
   assert.throws(()=>parseMetricSelection(bad,allowed));
 }
 assert.deepEqual(parseMetricSelection(select(allowed),allowed),select(allowed));
});
test("renderer uses only canonical financial values, caveats and availability",()=>{
 const e=position(null,null,-400.25);
 const r=renderMetricSelection(select(["position-value","position-pnl"]),e);
 assert.equal(r.facts.find(f=>f.id==="position-value").value,null);
 assert.equal(r.facts.find(f=>f.id==="position-value").availability,"unavailable");
 assert.equal(r.facts.find(f=>f.id==="position-pnl").value,"-400.25");
 assert.deepEqual(r.evidence,e);
 assert.equal(r.semanticVerified,false);
 assert.equal(r.partial,true);
 assert.throws(()=>renderMetricSelection(select(["position-pnl"]),e,["position-value"]));
 assert.throws(()=>renderMetricSelection(select(["position-value"]),[e[0],e[0]]));
 const zero=renderMetricSelection(select(["position-value"]),position(0,0,null));
 assert.equal(zero.facts[0].value,"0");
 assert.equal(zero.facts[0].availability,"available");
});
test("fixture omits values and has disjoint train and evaluation prompts",()=>{
 const f=fixture();
 assert.deepEqual(f,fixture());
 assert.deepEqual(Object.values(f).map(s=>s.length),[32,8,16]);
 const train=new Set(f.train.map(p=>p.row.messages[0].content));
 const validation=new Set(f.validation.map(p=>p.row.messages[0].content));
 for(const p of f.evaluation){
   assert.ok(!train.has(p.row.messages[0].content));
   assert.ok(!validation.has(p.row.messages[0].content));
 }
 for(const p of Object.values(f).flat()){
   const facts=JSON.parse(p.row.messages[0].content.split("\nUkazatele:\n")[1].split("\nOtázka: ")[0]);
   assert.ok(facts.every(x=>!("value" in x)));
   const expected=JSON.parse(p.row.messages[1].content);
   assert.deepEqual(parseMetricSelection(expected,p.meta.allowedIds),expected);
   assert.deepEqual(p.meta.expectedNumbers,[]);
 }
 assert.equal(f.evaluation.filter(p=>p.meta.missingValue).length,5);
});
test("fixed replay distinguishes accepted selection from exact selection",()=>{
 const batch=fixture().evaluation.flatMap((p,i)=>["base","adapter"].map(mode=>({id:"transfer-"+(i+1),mode,selection:JSON.parse(p.row.messages[1].content)})));
 const result=renderReplay(batch);
 assert.equal(result.length,32);
 assert.ok(result.every(r=>r.accepted&&r.exactSelection&&r.rendered.semanticVerified===false));
 batch[0].selection={...batch[0].selection,amount:900};
 batch[1].selection=select(["budget-expenses"]);
 const changed=renderReplay(batch);
 assert.equal(changed[0].accepted,false);
 assert.equal(changed[0].rendered,null);
 assert.equal(changed[1].accepted,true);
 assert.equal(changed[1].exactSelection,false);
 assert.throws(()=>renderReplay(batch.slice(1)));
});
