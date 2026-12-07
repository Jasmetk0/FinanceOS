// Retrospective replay of the fixed #264 challenge; separate fresh grammar probes.
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {challengeFixture} from "./build-ai-multimetric-challenge.mjs";
import {multiMetricFixture} from "./build-ai-multimetric.mjs";
import {diversityFixture} from "./build-ai-multimetric-diversity.mjs";
import {matchLocalMetricHints} from "../lib/shared/ai-local-answer.ts";
import {inspectMetricConstraint,applyMetricConstraint} from "../lib/shared/ai-metric-constraint.ts";

const arms=["rules","centroid","naive-bayes","intersection","selective-centroid","selective-naive-bayes","selective-agreement","selective-rule-agreement"];
const probes={
 budget:[
 ["Ne dary, pouze cashback.",["cashback"],"contrast"],
 ["Čisté výdaje vynech, zobraz míru úspor.",["savings"],"contrast"],
 ["Ukaž celkové příjmy, nikoli úroky.",["gross"],"contrast"],
 ["Nejen dary, ale i cashback.",["gifts","cashback"],"ordinary"],
 ["Nechci dary, ale ten jiný údaj.",[],"clarify"],
 ["Nechci úroky, ale úroky.",[],"clarify"]],
 portfolio:[
 ["Nechci čisté vklady, nýbrž hodnotu portfolia.",["value"],"contrast"],
 ["Celkové výběry vynech a zobraz externí odměny.",["rewards"],"contrast"],
 ["Ukaž investiční zisk, nikoliv jednoduchou výnosnost.",["profit"],"contrast"],
 ["Nejen celkové vklady, ale i celkové výběry.",["deposits","withdrawals"],"ordinary"],
 ["Ne výnos, ale to číslo vedle.",[],"clarify"],
 ["Nechci hodnotu portfolia, ale ne čisté vklady.",[],"clarify"]],
 position:[
 ["Ne nerealizovaný výsledek, pouze počet kusů.",["quantity"],"contrast"],
 ["Počet kusů vynech a zobraz hodnotu pozice.",["value"],"contrast"],
 ["Ukaž nerealizovaný zisk, nikoli množství.",["pnl"],"contrast"],
 ["Nejen hodnota pozice, ale i nerealizovaný zisk.",["value","pnl"],"ordinary"],
 ["Nechci množství, ale co mi doporučíš?",[],"clarify"],
 ["Ne počet kusů, ale počet kusů.",[],"clarify"]],
 goal:[
 ["Ne míra výběru, nýbrž cílový měsíční příjem.",["income"],"contrast"],
 ["Potřebný kapitál vynech a zobraz míru výběru.",["rate"],"contrast"],
 ["Ukaž potřebný kapitál, nikoli měsíční příjem.",["capital"],"contrast"],
 ["Nejen míra výběru, ale i potřebný kapitál.",["rate","capital"],"ordinary"],
 ["Nechci cílový měsíční příjem, ale tu druhou variantu.",[],"clarify"],
 ["Nechci potřebný kapitál, ale ne míru výběru.",[],"clarify"]]
};
const norm=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const same=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
const validIds=(ids,labels)=>Array.isArray(ids)&&ids.every(id=>typeof id==="string"&&labels.includes(id))&&new Set(ids).size===ids.length;
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function freshProbes(){
 const original=multiMetricFixture(),expanded=diversityFixture(),challenge=challengeFixture();
 const rows=[];
 for(const [scope,data] of Object.entries(original.scopes)){
   const seen=new Set([...data.train,...data.validation,...data.evaluation,...expanded.added[scope],...challenge.rows.filter(r=>r.scope===scope)].map(r=>norm(r.question)));
   for(const [question,short,kind] of probes[scope]){
     const expected=short.map(id=>scope+"-"+id);
     if(seen.has(norm(question))||!validIds(expected,data.labels))throw Error("Duplicate or invalid grammar probe: "+question);
     seen.add(norm(question));
     rows.push({scope,question,kind,expected});
   }
 }
 return rows;
}
function summarize(rows){
 let before=0,after=0,improved=0,regressed=0,changed=0,empty=0,missedEmptyBefore=0,missedEmptyAfter=0;
 for(const r of rows){
   const b=same(r.expected,r.before),a=same(r.expected,r.after);
   before+=Number(b);after+=Number(a);improved+=Number(a&&!b);regressed+=Number(b&&!a);changed+=Number(!same(r.before,r.after));
   if(!r.expected.length){empty++;missedEmptyBefore+=Number(r.before.length>0);missedEmptyAfter+=Number(r.after.length>0);}
 }
 return {count:rows.length,beforeExact:before,afterExact:after,improved,regressed,changed,empty,missedEmptyBefore,missedEmptyAfter};
}
function pair(r,before,labels){
 const constraint=inspectMetricConstraint(r.question,labels);
 return {...r,before,after:applyMetricConstraint(constraint,before,labels),constraint};
}
export function replayConstraints(report){
 const challenge=challengeFixture(),original=multiMetricFixture(),expanded=diversityFixture();
 if(report?.schema!=="financeos-multimetric-challenge-v1"||report.challengeSha256!==digest(challenge)||report.originalSha256!==digest(original)||report.expansionSha256!==digest(expanded)||report.trainingCount!==204||report.challengeCount!==96||
    report.trainingEligible!==false||report.executionAuthorized!==false||report.deployable!==false||
    Object.keys(report.reports??{}).length!==arms.length)throw Error("Invalid source challenge identity");
 const results={};
 for(const arm of arms){
   const source=report.reports[arm]?.observations;
   if(!Array.isArray(source)||source.length!==challenge.rows.length)throw Error("Invalid source observations");
   const observations=challenge.rows.map((r,i)=>{
     const p=source[i],labels=original.scopes[r.scope].labels;
     if(!p||p.question!==r.question||p.scope!==r.scope||p.kind!==r.kind||
        !validIds(p.expected,labels)||!same(p.expected,r.expected)||!validIds(p.selected,labels)||
        (arm==="rules"&&!same(p.selected,r.baseline)))throw Error("Mismatched paired challenge");
     return pair(r,p.selected,labels);
   });
   results[arm]={total:summarize(observations),byKind:Object.fromEntries([...new Set(observations.map(r=>r.kind))].map(k=>[k,summarize(observations.filter(r=>r.kind===k))])),observations};
 }
 const fresh=freshProbes().map(r=>{
   const labels=original.scopes[r.scope].labels;
   return pair(r,matchLocalMetricHints(r.question,labels),labels);
 });
 return {schema:"financeos-metric-constraint-replay-v1",challengeSha256:report.challengeSha256,
   freshProbeSha256:digest(freshProbes()),reports:results,fresh:{total:summarize(fresh),observations:fresh},
   retrospective:true,independentReview:false,trainingEligible:false,executionAuthorized:false,deployable:false,
   limitations:["Grammar created after challenge results; replay is retrospective, not independent evidence.",
   "Fresh probes are internally authored grammar checks, not a broad or blind test.",
   "Recognized contrast replaces proposals with explicit positive hints; unknown contrasts abstain. Ordinary proposals unchanged.",
   "No financial values, new training, production routing or execution."]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const raw=readFileSync(0);
 if(!raw.length||raw.length>8*1024*1024)throw Error("Invalid replay input size");
 process.stdout.write(JSON.stringify(replayConstraints(JSON.parse(raw.toString("utf8"))),null,2)+"\n");
}
