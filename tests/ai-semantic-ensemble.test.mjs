import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fuseSemanticRanks,selectEnsembleCandidate,ensemblePolicies,evaluateEnsemblePolicy} from "../training/semantic-ensemble.mjs";
import {ensembleGroups,runSemanticEnsembleExperiment} from "../scripts/experiment-ai-semantic-ensemble.mjs";
import {buildSemanticDiversityCorpus} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
const classes=["a","abstain","b"];
const p=(ranking)=>({candidate:ranking[0],ranking,knownFeatures:1});
const empty={candidate:"abstain",ranking:[],knownFeatures:0};
test("rank fusion is independent of member score scales and respects abstention",()=>{
 const a=p(["a","b","abstain"]),b=p(["a","abstain","b"]);
 const f=fuseSemanticRanks([a,b],classes);
 assert.equal(f.candidate,"a");assert.equal(f.topVotes,2);assert.equal(f.members,2);
 assert.deepEqual(f,fuseSemanticRanks([{...a,margin:999},{...b,margin:-100}],classes));
 assert.equal(selectEnsembleCandidate(f,ensemblePolicies()[3]).candidate,"a");
 const none=fuseSemanticRanks([empty,empty],classes);
 assert.equal(none.candidate,"abstain");assert.deepEqual(none.ranking,[]);
 assert.equal(selectEnsembleCandidate(none,ensemblePolicies()[0]).candidate,"abstain");
 const mixed=fuseSemanticRanks([a,empty],classes);
 assert.equal(mixed.candidate,"abstain");
 assert.equal(mixed.knownMembers,1);
});
test("ties, disagreement and invalid rankings are handled conservatively",()=>{
 const a=p(["a","b","abstain"]),b=p(["b","a","abstain"]);
 const f=fuseSemanticRanks([a,b],classes);
 assert.equal(f.margin,0);
 assert.equal(selectEnsembleCandidate(f,ensemblePolicies()[0]).reason,"rank-separation");
 const c=p(["a","abstain","b"]);
 const g=fuseSemanticRanks([a,b,c],classes);
 assert.equal(g.candidate,"a");
 assert.equal(selectEnsembleCandidate(g,ensemblePolicies()[3]).reason,"member-disagreement");
 for(const bad of [{...a,ranking:["a","a","b"]},{...a,candidate:"b"},{...empty,candidate:"a"},{...a,knownFeatures:-1}]){
   assert.throws(()=>fuseSemanticRanks([bad],classes));
 }
 assert.throws(()=>evaluateEnsemblePolicy([{split:"test"}],ensemblePolicies()[0]));
});
test("eight fixed learned members and sixteen policies preserve validation inventory",()=>{
 const r=runSemanticEnsembleExperiment();
 assert.equal(r.datasetSha256,"c6313cbf19134d74d4ddb6ed56f7c5d848b962cd3d669716f229373773bd1785");
 assert.equal(r.trainingRows,254);assert.equal(r.validationRows,72);assert.equal(r.classes,34);
 assert.equal(r.testEvaluated,false);assert.equal(r.selectedEnsemble,null);assert.equal(r.trainingApproved,false);
 assert.equal(r.deployable,false);assert.equal(r.confidenceCalibrated,false);
 assert.equal(r.modelIdentities.length,8);assert.equal(r.results.length,16);
 const expected=[...new Set(ensembleGroups().flatMap(g=>g.members))].sort();
 assert.deepEqual(r.modelIdentities.map(m=>m.id).sort(),expected);
 for(const m of r.modelIdentities)assert.match(m.modelSha256,/^[a-f0-9]{64}$/);
 const individual=new Map(r.individual.map(m=>[m.id,m]));
 for(const [id,correct,unsupportedAccepted] of [["char-baseline",55,1],["char-baseline-repeat",55,1],["hybrid-baseline",55,1],["hybrid-baseline-repeat",58,0],["hybrid-mask",58,2],["hybrid-mask-repeat",56,2],["bayes-char",47,4],["bayes-hybrid",48,3]]){
   assert.deepEqual(individual.get(id),{id,correct,unsupportedAccepted});
 }
 const ids=buildSemanticDiversityCorpus().filter(x=>x.split==="validation").map(x=>x.id);
 for(const {evaluation:e} of r.results){
   assert.equal(e.total,72);assert.deepEqual(e.observations.map(o=>o.id),ids);
   assert.equal(e.accepted,e.correctAccepted+e.wrongAccepted);
   assert.equal(e.correct,e.correctAccepted+6-e.unsupportedAccepted);
   assert.equal(e.accepted+e.rejectedSupported+6-e.unsupportedAccepted,72);
   assert.equal(e.acceptedPrecision,e.accepted?e.correctAccepted/e.accepted:null);
 }
 for(let i=0;i<r.results.length;i+=4){
   const [rank,margin,half,all]=r.results.slice(i,i+4).map(x=>x.evaluation);
   assert.ok(margin.accepted<=rank.accepted&&half.accepted<=rank.accepted&&all.accepted<=half.accepted);
 }
});
test("CLI refuses nonresearch invocations",()=>{
 for(const args of [[],["--test"],["--synthetic-research-only","extra"]]){
   const r=spawnSync(process.execPath,["scripts/experiment-ai-semantic-ensemble.mjs",...args],{encoding:"utf8"});
   assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
