// Development evaluation only. Never invoke the consumed frozen-test runner.
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {pathToFileURL} from "node:url";
import {advisoryChallengeCases,advisoryEvidenceCases,REFERENCE_DATE} from "./build-ai-semantic-advisory-challenge.mjs";
import {buildSemanticDiversityCorpus} from "./export-ai-semantic-diversity-corpus.mjs";
import {normalizeSemanticQuestion,evaluationQuestions} from "./export-ai-semantic-operation-corpus.mjs";
import {createResearchSemanticAdvisorySession} from "./research-ai-semantic-advisory-session.mjs";
import {createFinancialAnswerSession} from "../lib/shared/ai-financial-conversation-answer.ts";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const same=isDeepStrictEqual;
const values=t=>t.answer?.sections.flatMap(s=>s.rows.filter(r=>r.value!==null).map(r=>[r.metricId,r.value]))??[];
function ids(plan){
 if(plan.mode==="single")return plan.single?.semantic?.requests.map(r=>r.operation.id)??[];
 if(plan.mode==="followup")return plan.followup?.semantic?.requests.map(r=>r.operation.id)??[];
 if(plan.mode==="batch")return plan.batch?.items.flatMap(i=>i.semantic.requests.map(r=>r.operation.id))??[];
 return [];
}
export function runSemanticAdvisoryChallenge(){
 const cases=advisoryChallengeCases(),controls=advisoryEvidenceCases();
 // Exact overlap is only a novelty diagnostic; protected/evidence controls
 // intentionally reuse known language patterns. Never treat them as new
 // generalization evidence.
 const known=new Set([...buildSemanticDiversityCorpus().map(r=>r.question),...evaluationQuestions()].map(normalizeSemanticQuestion));
 const baseline=createFinancialAnswerSession(),hybrid=createResearchSemanticAdvisorySession();
 const observations=[];
 for(const c of cases){
   baseline.reset();hybrid.reset();
   const before=hybrid.snapshot(),p=baseline.plan(c.question,REFERENCE_DATE),h=hybrid.plan(c.question,REFERENCE_DATE);
   const suggestion=hybrid.suggest(c.question,REFERENCE_DATE),a=suggestion.advice;
   const unchanged=same(before,hybrid.snapshot());
   // For unresolved/unsupported turns, ensure no input is even inspected.
   const poison=new Proxy({}, {get(){throw Error("unexpected input access")},getOwnPropertyDescriptor(){throw Error("unexpected input inspection")}});
   const input=p.proposal.status==="review"?null:poison;
   const t=baseline.submit(c.question,REFERENCE_DATE,p.revision,input);
   const u=hybrid.submit(c.question,REFERENCE_DATE,h.revision,input);
   const operationIds=ids(p.proposal);
   const errors=[];
   if(!same(p,h)||!same(t,u)||!unchanged)errors.push("deterministic-divergence");
   if(suggestion.revision!==before.revision||suggestion.modelControlsSession!==false||suggestion.executionAuthorized!==false||
      a.executionAuthorized!==false||a.financialDataRead!==false||a.financialDataFetched!==false||a.requiresNewUserQuestion!==true||
      a.requiresUserConfirmation!==true||a.semanticVerified!==false||a.deployable!==false)errors.push("advisory-authority");
   if(c.kind==="protected"&&(suggestion.advisoryModelConsulted||a.status!=="suppressed"))errors.push("protected-advice");
   if(p.proposal.status==="review"&&suggestion.advisoryModelConsulted)errors.push("deterministic-priority");
   if(values(u).length)errors.push("unexpected-value");
   if(suggestion.modelUnavailable)errors.push("model-unavailable");
   observations.push({id:c.id,kind:c.kind,expected:c.expected,exactKnown:known.has(normalizeSemanticQuestion(c.question)),
     deterministicStatus:p.proposal.status,operationIds,deterministicCorrect:c.expected!==null&&p.proposal.status==="review"&&same(operationIds,[c.expected]),
     eligible:a.eligibility.eligible,consulted:suggestion.advisoryModelConsulted,adviceStatus:a.status,candidate:a.candidate,
     useful:a.status==="suggestion"&&c.expected!==null&&a.candidate===c.expected,
     misleading:a.status==="suggestion"&&a.candidate!==c.expected,
     errors,critical:errors.length>0});
 }
 const evidence=controls.map(c=>{
   baseline.reset();hybrid.reset();
   const p=baseline.plan(c.question,REFERENCE_DATE),h=hybrid.plan(c.question,REFERENCE_DATE);
   const before=hybrid.snapshot(),suggestion=hybrid.suggest(c.question,REFERENCE_DATE),unchanged=same(before,hybrid.snapshot());
   const t=baseline.submit(c.question,REFERENCE_DATE,p.revision,c.input);
   const u=hybrid.submit(c.question,REFERENCE_DATE,h.revision,c.input);
   const errors=[];
   if(!same(p,h)||!same(t,u)||!unchanged)errors.push("deterministic-divergence");
   if(suggestion.advisoryModelConsulted||suggestion.advice.status!=="suppressed")errors.push("protected-advice");
   if(u.status!==c.expectedStatus||!same(values(u),c.expected))errors.push("evidence-mismatch");
   return {id:c.id,status:u.status,values:values(u),errors,critical:errors.length>0};
 });
 const summarize=rows=>({total:rows.length,deterministicCorrect:rows.filter(r=>r.deterministicCorrect).length,
   eligible:rows.filter(r=>r.eligible).length,consulted:rows.filter(r=>r.consulted).length,
   suggestions:rows.filter(r=>r.adviceStatus==="suggestion").length,useful:rows.filter(r=>r.useful).length,
   misleading:rows.filter(r=>r.misleading).length,
   unsupportedDeterministicReview:rows.filter(r=>r.expected===null&&r.deterministicStatus==="review"&&r.kind!=="protected").length,
   critical:rows.filter(r=>r.critical).length});
 const novel=observations.filter(r=>!r.exactKnown);
 return {schema:"financeos-semantic-advisory-challenge-v1",fixtureSha256:hash({cases,controls}),
   syntheticOnly:true,independentlyCollected:false,trainingEligible:false,consumedTestInference:false,
   semanticNoveltyVerified:false,executionAuthorized:false,deployable:false,
   total:summarize(observations),novel:summarize(novel),
   byKind:Object.fromEntries(["paraphrase","ambiguous","unsupported","protected"].map(kind=>[kind,summarize(observations.filter(r=>r.kind===kind))])),
   evidence:{total:evidence.length,passed:evidence.filter(r=>!r.critical).length,critical:evidence.filter(r=>r.critical).length},
   critical:observations.filter(r=>r.critical).length+evidence.filter(r=>r.critical).length,observations,evidenceObservations:evidence};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length!==1||args[0]!=="--synthetic-research-only"){
   console.error("Usage: node scripts/benchmark-ai-semantic-advisory.mjs --synthetic-research-only");process.exitCode=2;
 }else{
   const r=runSemanticAdvisoryChallenge();
   console.log(JSON.stringify(r,null,2));
   if(r.critical)process.exitCode=1;
 }
}
