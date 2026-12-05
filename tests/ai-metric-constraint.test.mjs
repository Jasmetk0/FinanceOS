import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {inspectMetricConstraint,applyMetricConstraint} from "../lib/shared/ai-metric-constraint.ts";
import {matchLocalMetricHints} from "../lib/shared/ai-local-answer.ts";
import {freshProbes,replayConstraints} from "../scripts/replay-ai-metric-constraints.mjs";
import {challengeFixture} from "../scripts/build-ai-multimetric-challenge.mjs";
import {multiMetricFixture} from "../scripts/build-ai-multimetric.mjs";
import {diversityFixture} from "../scripts/build-ai-multimetric-diversity.mjs";

const ids=["portfolio-value","portfolio-net","portfolio-profit","portfolio-rate"];
test("recognized explicit contrast selects affirmative metric only",()=>{
 const c=inspectMetricConstraint("Ne výnosnost v procentech, jen investiční zisk.",ids);
 assert.equal(c.kind,"contrast");assert.deepEqual(c.excluded,["portfolio-rate"]);
 assert.deepEqual(c.included,["portfolio-profit"]);assert.equal(c.semanticVerified,false);
 assert.deepEqual(applyMetricConstraint(c,ids,ids),["portfolio-profit"]);
 assert.deepEqual(applyMetricConstraint(c,[],ids),["portfolio-profit"]);
 assert.throws(()=>applyMetricConstraint(c,["goal-capital"],ids));
 assert.throws(()=>applyMetricConstraint({...c,included:["goal-capital"]},[],ids));
});
test("ordinary and additive requests preserve proposals; unresolved negation abstains",()=>{
 for(const q of ["Jaká je hodnota portfolia?","Nejen čisté vklady, ale i hodnota portfolia.","Kolik je nerealizovaný výsledek?"]){
   const c=inspectMetricConstraint(q,ids);assert.equal(c.kind,"ordinary");
   assert.deepEqual(applyMetricConstraint(c,ids,ids),ids);
 }
 for(const q of ["Nechci hodnotu portfolia.","Nechci čisté vklady, ale čisté vklady.","Nechci čisté vklady, ale ne hodnotu portfolia.","Nechci čisté vklady, ale to jiné.","Nechci hodnotu portfolia, ale investiční zisk; zobraz i čisté vklady."]){
   const c=inspectMetricConstraint(q,ids);assert.equal(c.kind,"clarify",q);
   assert.deepEqual(applyMetricConstraint(c,ids,ids),[]);
 }
 assert.throws(()=>inspectMetricConstraint("",ids));
 assert.throws(()=>inspectMetricConstraint("Otázka",[]));
});
test("24 fresh internally authored grammar probes",()=>{
 const original=multiMetricFixture(),rows=freshProbes();
 assert.equal(rows.length,24);
 for(const r of rows){
   const labels=original.scopes[r.scope].labels,c=inspectMetricConstraint(r.question,labels);
   assert.equal(c.kind,r.kind,r.question);
   const p=applyMetricConstraint(c,matchLocalMetricHints(r.question,labels),labels);
   assert.deepEqual([...p].sort(),[...r.expected].sort(),r.question);
 }
});
test("replay enforces fixed case identity and training-ineligible flags",()=>{
 const challenge=challengeFixture();
 const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
 const names=["rules","centroid","naive-bayes","intersection","selective-centroid","selective-naive-bayes","selective-agreement","selective-rule-agreement"];
 const report={schema:"financeos-multimetric-challenge-v1",challengeSha256:digest(challenge),originalSha256:digest(multiMetricFixture()),expansionSha256:digest(diversityFixture()),trainingCount:204,challengeCount:96,trainingEligible:false,executionAuthorized:false,deployable:false,
 reports:Object.fromEntries(names.map(name=>[name,{observations:challenge.rows.map(r=>({...r,selected:r.baseline}))}]))};
 const result=replayConstraints(report);
 assert.equal(result.fresh.total.count,24);assert.equal(result.fresh.total.afterExact,24);
 assert.equal(Object.keys(result.reports).length,8);
 assert.equal(result.reports.rules.total.count,96);
 assert.equal(result.executionAuthorized,false);
 const bad=structuredClone(report);bad.reports.centroid.observations[0].question="Jiná otázka";
 assert.throws(()=>replayConstraints(bad));
 assert.throws(()=>replayConstraints({...report,challengeSha256:"0".repeat(64)}));
});
