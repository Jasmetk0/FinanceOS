import test from "node:test";
import assert from "node:assert/strict";
import {metricFixture} from "../scripts/build-ai-metric-classifier.mjs";
test("metric dataset is deterministic and balanced within four manually selected scopes",()=>{
 const f=metricFixture();
 assert.deepEqual(f,metricFixture());
 assert.deepEqual(Object.keys(f.scopes),["budget","portfolio","position","goal"]);
 const counts={train:0,validation:0,evaluation:0};
 for(const [scope,data] of Object.entries(f.scopes)){
   assert.equal(data.labels.at(-1),"clarify");
   assert.ok(data.labels.slice(0,-1).every(l=>l.startsWith(scope+"-")));
   for(const [split,n] of Object.entries({train:4,validation:1,evaluation:2})){
     counts[split]+=data[split].length;
     for(const label of data.labels)assert.equal(data[split].filter(r=>r.label===label).length,n);
     for(const row of data[split]){
       assert.deepEqual(Object.keys(row).sort(),["baseline","label","question"]);
       assert.ok(row.baseline.every(id=>data.labels.slice(0,-1).includes(id)));
     }
   }
 }
 assert.deepEqual(counts,{train:104,validation:26,evaluation:52});
});
