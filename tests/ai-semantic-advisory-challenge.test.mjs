import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {advisoryChallengeCases,advisoryEvidenceCases} from "../scripts/build-ai-semantic-advisory-challenge.mjs";
import {runSemanticAdvisoryChallenge} from "../scripts/benchmark-ai-semantic-advisory.mjs";
import {normalizeSemanticQuestion} from "../scripts/export-ai-semantic-operation-corpus.mjs";
test("challenge covers all 22 canonical metrics, ambiguous and unsupported questions, and protected paths",()=>{
 const cases=advisoryChallengeCases(),controls=advisoryEvidenceCases();
 assert.equal(cases.length,50);assert.equal(controls.length,8);
 assert.equal(new Set([...cases,...controls].map(r=>r.id)).size,58);
 assert.equal(new Set(cases.map(r=>normalizeSemanticQuestion(r.question))).size,50);
 assert.equal(new Set(cases.filter(r=>r.kind==="paraphrase").map(r=>r.expected)).size,22);
 assert.equal(cases.filter(r=>r.kind==="ambiguous").length,4);
 assert.equal(cases.filter(r=>r.kind==="unsupported").length,8);
 assert.equal(cases.filter(r=>r.kind==="protected").length,16);
});
test("real locked advisory challenge preserves deterministic authority and reports all quality outcomes",()=>{
 const r=runSemanticAdvisoryChallenge();
 assert.equal(r.total.total,50);assert.equal(r.evidence.total,8);
 assert.equal(r.consumedTestInference,false);assert.equal(r.deployable,false);
 assert.equal(r.trainingEligible,false);assert.equal(r.semanticNoveltyVerified,false);
 assert.equal(r.critical,0,JSON.stringify([...r.observations,...r.evidenceObservations].filter(o=>o.critical)));
 assert.equal(r.evidence.passed,8);
 assert.equal(r.total.suggestions,r.total.useful+r.total.misleading);
 assert.equal(r.byKind.protected.consulted,0);assert.equal(r.byKind.protected.suggestions,0);
 assert.equal(r.novel.total,r.observations.filter(o=>!o.exactKnown).length);
 assert.ok(r.total.consulted>0);
 assert.equal(r.total.consulted,r.total.eligible);
 assert.equal(r.observations.filter(o=>o.deterministicStatus==="review"&&o.consulted).length,0);
});
test("CLI requires research-only flag",()=>{
 for(const args of [[],["--test"],["--synthetic-research-only","extra"]]){
   const r=spawnSync(process.execPath,["scripts/benchmark-ai-semantic-advisory.mjs",...args],{encoding:"utf8"});
   assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
