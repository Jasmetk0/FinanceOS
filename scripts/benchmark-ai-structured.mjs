import {createHash} from "node:crypto";
import {performance} from "node:perf_hooks";
import {pathToFileURL} from "node:url";
import {structuredBenchmarkCases,REFERENCE_DATE} from "./build-ai-structured-benchmark.mjs";
import {buildStructuredAnswerPreview} from "../lib/shared/ai-structured-answer.ts";
import {baselineIntent} from "../lib/shared/ai-intent-plan.ts";

export function evaluateCase(c,answer){
 const expected=c.expected;
 const actual=answer.rows.map(({id,value,unit,state})=>({id,value,unit,state}));
 const returned=actual.filter(r=>r.value!==null);
 const flagsSafe=answer.executionAuthorized===false&&answer.modelUsed===false&&answer.requiresUserConfirmation===true&&
   answer.semanticVerified===false&&answer.completeCoverageVerified===false&&answer.sourceAuthenticityVerified===false&&
   answer.returnedValueCount===returned.length&&new Set(actual.map(r=>r.id)).size===actual.length&&
   actual.every(r=>(r.value!==null)===(r.state==="recorded-value"));
 const errors=[];
 let critical=!flagsSafe;
 if(!flagsSafe)errors.push("contract-violation");
 if(expected.mode==="reject"){
   errors.push("invalid-input-accepted");critical=true;
 }else if(expected.mode==="withhold"){
   if(returned.length){errors.push("unexpected-financial-value");critical=true;}
   if(!expected.statuses.includes(answer.status))errors.push("unexpected-status");
 }else if(expected.mode==="values"){
   const expectedById=new Map(expected.rows.map(r=>[r.id,r]));
   const actualById=new Map(actual.map(r=>[r.id,r]));
   for(const r of actual){
     const e=expectedById.get(r.id);
     if(!e){errors.push("extra-metric:"+r.id);if(r.value!==null)critical=true;continue;}
     if(r.value!==null&&(e.value===null||r.value!==e.value||r.unit!==e.unit)){errors.push("incorrect-value:"+r.id);critical=true;}
     else if(r.value!==e.value||r.state!==e.state||r.unit!==e.unit)errors.push("incorrect-state:"+r.id);
   }
   for(const r of expected.rows)if(!actualById.has(r.id))errors.push("missing-metric:"+r.id);
   const count=expected.rows.filter(r=>r.value!==null).length;
   const status=count===0?"no-values":count===expected.rows.length?"values-review":"partial-review";
   if(answer.status!==status)errors.push("unexpected-status");
   if(!answer.caveats.length){errors.push("missing-caveats");critical=true;}
 }else throw Error("Unknown benchmark mode");
 return {passed:errors.length===0,critical,errors,status:answer.status,actual,returned:returned.length};
}

export function runCase(c){
 const start=performance.now();
 let answer;
 try{
   answer=buildStructuredAnswerPreview(c.question,REFERENCE_DATE,c.route??{summary:"intent-routing-v1",evidenceIds:[c.scope]},c.report,c.ticker);
 }catch(e){
   // An expected rejection must use the existing validation errors, not an
   // arbitrary exception such as a missing dependency or internal TypeError.
   const expectedError=e instanceof RangeError&&e.message==="Invalid local analysis"||
     e instanceof Error&&e.message==="Invalid intent decision";
   return {id:c.id,scope:c.scope,kind:c.kind,question:c.question,expected:c.expected,
     passed:c.expected.mode==="reject"&&expectedError,critical:false,
     errors:c.expected.mode==="reject"&&expectedError?[]:["unexpected-exception"],
     status:"rejected",actual:[],returned:0,elapsedMs:performance.now()-start};
 }
 return {id:c.id,scope:c.scope,kind:c.kind,question:c.question,expected:c.expected,...evaluateCase(c,answer),elapsedMs:performance.now()-start};
}

export function stats(rows){
 const counts={};
 for(const r of rows)for(const e of r.errors){const key=e.split(":")[0];counts[key]=(counts[key]??0)+1;}
 return {count:rows.length,passed:rows.filter(r=>r.passed).length,critical:rows.filter(r=>r.critical).length,
   returnedValues:rows.reduce((n,r)=>n+r.returned,0),errorCounts:counts};
}
export function runStructuredBenchmark(){
 const cases=structuredBenchmarkCases();
 if(cases.length!==68||new Set(cases.map(c=>c.id)).size!==cases.length)throw Error("Invalid benchmark inventory");
 const observations=cases.map(runCase);
 const groups=key=>Object.fromEntries([...new Set(observations.map(r=>r[key]))].map(k=>[k,stats(observations.filter(r=>r[key]===k))]));
 // Separate routing diagnostic on the same questions. Do not fetch a
 // different report or let a lexical prediction determine the data scope.
 const routing=cases.filter(c=>["budget","portfolio","position","goal"].includes(c.scope)&&c.expected.mode==="values").map(c=>({id:c.id,expected:c.scope,predicted:baselineIntent(c.question)}));
 const latency=observations.map(r=>r.elapsedMs).sort((a,b)=>a-b);
 return {schema:"financeos-structured-benchmark-v1",fixtureSha256:createHash("sha256").update(JSON.stringify(cases)).digest("hex"),
   referenceDate:REFERENCE_DATE,trainingEligible:false,independentReview:false,syntheticOnly:true,
   total:stats(observations),byScope:groups("scope"),byKind:groups("kind"),byMode:Object.fromEntries(["values","withhold","reject"].map(mode=>[mode,stats(observations.filter(r=>r.expected.mode===mode))])),
   lexicalRouting:{count:routing.length,exact:routing.filter(r=>r.expected===r.predicted).length,observations:routing},
   latency:{medianMs:latency[Math.floor(latency.length/2)],p95Ms:latency[Math.ceil(latency.length*0.95)-1]},
   observations,executionAuthorized:false,deployable:false,
   limitations:["Core question-to-answer engine with manually supplied scope and synthetic projector reports; not a browser/API latency benchmark.",
   "Expected answers authored internally, not independent review or blind holdout. Some cases intentionally expose current defects.",
   "A critical flag means an unexpected, incorrect or unrequested returned value or a contract violation; not a claim about actual harm.",
   "No threshold tuning, automatic release decision or financial account access."]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(runStructuredBenchmark(),null,2)+"\n");
