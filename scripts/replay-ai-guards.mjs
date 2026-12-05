import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {inspectFinancialNumberGrounding} from "../lib/server/ai-numeric-grounding.ts";
import {inspectFinancialMetricGrounding,inspectFinancialAvailabilityGrounding} from "../lib/server/ai-metric-grounding.ts";

const FIXTURE=new URL("../tests/fixtures/ai-guard-replay-v1.json",import.meta.url);
const refs=["exact-summary","known-content-error","unclassified"];
const arms=["smollm2-transfer","qwen-transfer","qwen-plain","qwen-explicit-status"];
const fail=()=>{throw Error("Invalid fixed guard replay fixture");};
export function replayGuardFixture(){
 const fixture=JSON.parse(readFileSync(FIXTURE,"utf8"));
 if(fixture.schema!=="financeos-guard-replay-fixture-v1"||fixture.syntheticOnly!==true||fixture.trainingEligible!==false||!Array.isArray(fixture.rows)||fixture.rows.length!==32)fail();
 const seen=new Set();
 const rows=fixture.rows.map(row=>{
   const key=row.job+":"+row.caseId;
   if(seen.has(key)||!arms.includes(row.arm)||!refs.includes(row.reference)||!["position","missing"].includes(row.family))fail();
   seen.add(key);
   const p=row.projection;
   if(!p||![p.valueCzk,p.pnlCzk,p.quantity].every(v=>v===null||Number.isSafeInteger(v)))fail();
   const evidence=buildPositionAnalysis("PILOT",{assetCount:1,holdingCount:1,quantityCount:p.quantity===null?0:1,quantity:p.quantity,valueCount:p.valueCzk===null?0:1,valueCzk:p.valueCzk,pnlCount:p.pnlCzk===null?0:1,pnlCzk:p.pnlCzk}).findings;
   let summary;
   try{summary=JSON.parse(row.actual).summary;}catch{}
   if(typeof summary!=="string"||!summary.trim())fail();
   if((row.reference==="exact-summary")!==(summary===row.expected.summary))fail();
   const numeric=inspectFinancialNumberGrounding(summary,evidence);
   const metric=inspectFinancialMetricGrounding(summary,evidence);
   const availability=inspectFinancialAvailabilityGrounding(summary,evidence);
   return {arm:row.arm,job:row.job,caseId:row.caseId,family:row.family,reference:row.reference,
     originalFormatValid:row.original.validFormat,originalExactEvidence:row.original.exactEvidence,
     originalExactExpected:row.original.exactExpected,numericPassed:numeric.passed,metricPassed:metric.passed,
     metricClaimsChecked:metric.checkedCount,guardPassed:numeric.passed&&metric.passed,
     availabilityPassed:availability.passed,availabilityClaimsChecked:availability.checkedCount,combinedGuardPassed:numeric.passed&&metric.passed&&availability.passed};
 });
 const summarize=group=>({count:group.length,originalFormatValid:group.filter(r=>r.originalFormatValid).length,
   numericRejected:group.filter(r=>!r.numericPassed).length,metricRejected:group.filter(r=>!r.metricPassed).length,
   additionalMetricRejected:group.filter(r=>r.numericPassed&&!r.metricPassed).length,
   availabilityRejected:group.filter(r=>!r.availabilityPassed).length,
   additionalAvailabilityRejected:group.filter(r=>r.guardPassed&&!r.availabilityPassed).length,
   combinedRejected:group.filter(r=>!r.combinedGuardPassed).length,
   eitherRejected:group.filter(r=>!r.guardPassed).length,passed:group.filter(r=>r.guardPassed).length,
   noMetricClaimsChecked:group.filter(r=>r.metricClaimsChecked===0).length,
   byReference:Object.fromEntries(refs.map(ref=>{const a=group.filter(r=>r.reference===ref);return [ref,{count:a.length,rejected:a.filter(r=>!r.guardPassed).length,passed:a.filter(r=>r.guardPassed).length,combinedRejected:a.filter(r=>!r.combinedGuardPassed).length}];}))});
 return {schema:"financeos-guard-replay-v2",syntheticOnly:true,trainingEligible:false,deployable:false,
   overall:summarize(rows),originalFormatValidOnly:summarize(rows.filter(r=>r.originalFormatValid)),
   arms:Object.fromEntries(arms.map(arm=>[arm,summarize(rows.filter(r=>r.arm===arm))])),rows,
   limitations:["Retrospective replay of actual adapter summaries onto reconstructed deterministic position evidence, not original prompts or live endpoint acceptance.",
     "The production projector excludes unrelated cash flows and price-per-unit distractors; this changes the evidence relative to the pilot.",
     "Original evidence IDs and format are reported separately, not mapped into production IDs.",
     "Exact-summary is a narrow positive reference, not full correctness; known-content-error labels are author judgments, other cases remain unclassified.",
     "guardPassed retains the original two-guard baseline; combinedGuardPassed adds availability checks.",
     "No general false-positive rate, independent holdout, authenticated provenance or deployment approval."]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 console.log(JSON.stringify(replayGuardFixture(),null,2));
}
