import test from "node:test";
import assert from "node:assert/strict";
import {multiMetricFixture} from "../scripts/build-ai-multimetric.mjs";
import {metricFixture} from "../scripts/build-ai-metric-classifier.mjs";
test("multi-label fixture preserves single-metric splits and adds explicit empty and multi-target rows",()=>{
 const f=multiMetricFixture(),old=metricFixture();
 assert.deepEqual(f,multiMetricFixture());
 const totals={train:0,validation:0,evaluation:0};
 for(const [scope,data] of Object.entries(f.scopes)){
   assert.deepEqual(data.labels,old.scopes[scope].labels.filter(l=>l!=="clarify"));
   for(const [split,extra,multiple] of [["train",10,7],["validation",5,3],["evaluation",8,5]]){
     const rows=data[split],original=old.scopes[scope][split].filter(r=>r.label!=="clarify").map(r=>({question:r.question,expected:[r.label],baseline:r.baseline}));
     assert.deepEqual(rows.slice(0,original.length),original);
     assert.equal(rows.length,original.length+extra);
     assert.equal(rows.filter(r=>r.expected.length>1).length,multiple);
     assert.equal(rows.filter(r=>!r.expected.length).length,extra-multiple);
     assert.ok(rows.every(r=>r.expected.every(id=>data.labels.includes(id))));
     totals[split]+=rows.length;
   }
 }
 assert.deepEqual(totals,{train:128,validation:42,evaluation:76});
});
