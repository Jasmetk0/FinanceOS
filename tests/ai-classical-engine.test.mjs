import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {classicalFeatures,loadClassicalEngine} from "../lib/shared/ai-classical-engine.ts";

const root=fileURLToPath(new URL("../",import.meta.url));
function fixture(t){
 const temp=mkdtempSync(join(tmpdir(),"financeos-classical-"));
 t.after(()=>rmSync(temp,{recursive:true,force:true}));
 const out=join(temp,"export");
 const run=spawnSync(process.env.PYTHON??"python3",["-B","training/export_classical_engine.py","--output",out,"--pilot-confirmed"],{cwd:root,encoding:"utf8",timeout:60000});
 assert.equal(run.status,0,run.stderr);
 return {text:readFileSync(join(out,"engine.json"),"utf8"),parity:JSON.parse(readFileSync(join(out,"parity.json"),"utf8"))};
}
test("Czech normalized features match punctuation and casing",()=>{
 assert.deepEqual(classicalFeatures("ÚČET!"),classicalFeatures("ucet"));
 assert.equal(classicalFeatures("Stav účtu").get("b:stav uctu"),1);
 assert.equal(classicalFeatures("účtu").get("c:uct"),1);
 assert.equal(classicalFeatures("🦄").size,0);
});
test("all 115 Python reference probes match both TypeScript methods",t=>{
 const {text,parity}=fixture(t),engine=loadClassicalEngine(text);
 assert.equal(parity.probes.length,115);
 for(const p of parity.probes){
   for(const method of ["centroid","naive-bayes"]){
     const result=engine.predict(p.question,method),reference=p[method];
     assert.equal(result.decision,reference.decision,p.question+" "+method);
     assert.equal(result.reason,reference.reason);
     for(const side of ["router","gate"]){
       for(const key of ["decision","runnerUp","knownFeatures","tieOrUnknown"])assert.equal(result[side][key],reference[side][key],p.question+" "+method+" "+side+" "+key);
       assert.ok(Math.abs(result[side].margin-reference[side].margin)<1e-10);
     }
     assert.equal(result.plan.executionAuthorized,false);
     assert.equal(result.plan.requiresUserConfirmation,true);
     assert.equal(result.plan.semanticVerified,false);
   }
 }
 assert.equal(engine.predict("🦄","naive-bayes").decision,"clarify");
 for(const bad of ["","  DividendY!  ","a\nb","x".repeat(301),null])assert.throws(()=>engine.predict(bad,"centroid"));
 assert.throws(()=>engine.predict("Účet?","other"));
});
test("strict sparse model parser rejects malformed or unsafe shapes",t=>{
 const {text}=fixture(t);
 const mutate=fn=>{const b=JSON.parse(text);fn(b);assert.throws(()=>loadClassicalEngine(JSON.stringify(b)));};
 mutate(b=>{b.executionAuthorized=true;});
 mutate(b=>{b.models.centroid.router.classes[0].label="unknown";});
 mutate(b=>{b.models.centroid.router.vocabulary[1]=b.models.centroid.router.vocabulary[0];});
 mutate(b=>{b.models.centroid.router.classes[0].weights[0][0]=-1;});
 mutate(b=>{b.models.centroid.router.classes[0].weights[0][1]=100;});
 mutate(b=>{b.models["naive-bayes"].gate.classes[0].bias=-0.1;});
 mutate(b=>{b.training.routerSha256="bad";});
 mutate(b=>{b.models.centroid.gate.execute="external";});
 assert.throws(()=>loadClassicalEngine(" ".repeat(2*1024*1024+1)));
});
