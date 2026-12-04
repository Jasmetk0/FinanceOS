import {prepareStudioBundle} from "./ai-evaluation-studio.ts";
import {CHAT_ANALYSIS_QUESTIONS} from "../shared/local-analysis.ts";
export const SELECTION_SCHEMA="financeos-model-selection-v1";
export const SELECTION_POLICY={minCandidates:2,maxCandidates:6,minRuns:2,maxRuns:5,minPassRatePct:90} as const;
type Run=ReturnType<typeof prepareStudioBundle>;
type Candidate={model:string;digest:string;runs:Run[]};
const median=(values:number[])=>{
 const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
 return sorted.length?(sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2):null;
};
/** Compare only exact current-suite bundles and equal repetitions of a single
 * prompt variant. Imported digests, latency and verdicts are not authenticated.
 * No deployment decision or automatic promotion is made here. */
export function compareModelCandidates(raw:unknown){
 const p=SELECTION_POLICY;
 if(!Array.isArray(raw)||raw.length<p.minCandidates*p.minRuns||raw.length>p.maxCandidates*p.maxRuns)throw Error("Invalid selection batch size");
 const candidates=new Map<string,Candidate>(),names=new Map<string,string>(),hashes=new Set<string>();
 let prompt:Run["summary"]["prompt"]|null=null;
 for(const item of raw){
   const run=prepareStudioBundle({action:"validate",bundle:item});
   if(!run.bundle.modelDigest)throw Error("Candidate requires a declared model digest");
   const digest=run.bundle.modelDigest.replace(/^sha256:/,""),model=run.summary.model;
   if(hashes.has(run.summary.reportHash))throw Error("Repeated evaluation report");
   hashes.add(run.summary.reportHash);
   if(prompt&&JSON.stringify(prompt)!==JSON.stringify(run.summary.prompt))throw Error("Prompt experiment mismatch");
   prompt=run.summary.prompt;
   if(names.has(model)&&names.get(model)!==digest)throw Error("Model name refers to different digests");
   names.set(model,digest);
   const prior=candidates.get(digest);
   if(prior&&prior.model!==model)throw Error("Different model aliases share one digest");
   if(prior)prior.runs.push(run);
   else candidates.set(digest,{model,digest,runs:[run]});
 }
 if(candidates.size<p.minCandidates||candidates.size>p.maxCandidates)throw Error("Invalid candidate count");
 const repeats=[...candidates.values()][0].runs.length;
 if(repeats<p.minRuns||repeats>p.maxRuns||[...candidates.values()].some(c=>c.runs.length!==repeats))throw Error("Unequal or unsupported repetition count");
 const results=[...candidates.values()].map(c=>{
   const sums=c.runs.map(r=>r.summary);
   const caseCount=sums[0].caseCount;
   const pending=sums.reduce((n,s)=>n+s.semantic.pending,0),critical=sums.reduce((n,s)=>n+s.semantic.critical,0),technical=sums.reduce((n,s)=>n+s.semantic.technical,0);
   const passed=sums.reduce((n,s)=>n+s.semantic.passed,0),worstPassed=Math.min(...sums.map(s=>s.semantic.passed));
   const worstPassRatePct=pending?null:100*worstPassed/caseCount;
   const reasons:string[]=[];
   if(pending)reasons.push("pending-review");
   if(critical)reasons.push("critical-financial-failure");
   if(technical)reasons.push("technical-failure");
   if(worstPassRatePct!==null&&worstPassRatePct<p.minPassRatePct)reasons.push("below-worst-run-threshold");
   const topics=CHAT_ANALYSIS_QUESTIONS.map(q=>{
     const verdicts=c.runs.flatMap(r=>r.bundle.report.results.flatMap((result,i)=>result.topic===q.id?[r.bundle.review.cases[i].verdict]:[]));
     return {topic:q.id,cases:verdicts.length,passed:verdicts.filter(v=>v==="pass").length,failed:verdicts.filter(v=>v==="fail").length,
       critical:verdicts.filter(v=>v==="critical-failure").length,technical:verdicts.filter(v=>v==="technical-failure").length,pending:verdicts.filter(v=>v==="pending").length};
   });
   const latencies=sums.flatMap(s=>s.medianValidLatencyMs===null?[]:[s.medianValidLatencyMs]);
   return {model:c.model,declaredDigest:c.digest,repeats,caseCount,eligible:reasons.length===0,reasons,pending,critical,technical,
     passed:pending?null:passed,worstPassed:pending?null:worstPassed,
     passRatePct:pending?null:100*passed/(caseCount*repeats),worstPassRatePct,
     medianOfRunMedianLatencyMs:median(latencies),topics,reportHashes:sums.map(s=>s.reportHash)};
 });
 results.sort((a,b)=>a.model<b.model?-1:a.model>b.model?1:0);
 const complete=results.every(c=>c.pending===0);
 const eligible=results.filter(c=>c.eligible);
 // Quality-first comparison; latency is deliberately not a tie breaker
 // because the bundles contain no authenticated execution environment.
 const ranked=eligible.slice().sort((a,b)=>b.worstPassed!-a.worstPassed!||b.passed!-a.passed!);
 const tied=ranked.length>1&&ranked[0].worstPassed===ranked[1].worstPassed&&ranked[0].passed===ranked[1].passed;
 const preferred=complete&&ranked.length&&!tied?ranked[0]:null;
 return {schema:SELECTION_SCHEMA,suite:([...candidates.values()][0].runs[0].bundle.report.suite),
   fingerprint:([...candidates.values()][0].runs[0].bundle.report.fingerprint),prompt,policy:p,repeats,complete,results,
   outcome:!complete?"review-incomplete":!ranked.length?"no-eligible-candidate":tied?"quality-tie":"provisional-preference",
   preferred:preferred?{model:preferred.model,declaredDigest:preferred.declaredDigest}:null,
   limitations:["Declared model digests and human verdicts are not authenticated.","Identical benchmark and prompt do not establish equal hardware/runtime conditions or independent runs.","Latency is descriptive, not a selection tie breaker.","Development-suite accuracy is not independent generalization evidence.","Ollama digest does not identify a compatible Hugging Face training checkpoint; separate preflight and provenance required.","No automatic training, deployment or promotion."]};
}
