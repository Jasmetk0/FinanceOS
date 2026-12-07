import type {StudioBundle} from "../server/ai-evaluation-studio.ts";
import type {Manifest} from "./ai-browser-experiment.ts";
export const REVIEW_FILTERS=["all","pending","pass","fail","critical-failure","technical-failure","missing-markers"] as const;
export type ReviewFilter=typeof REVIEW_FILTERS[number];
export function reviewQueue(bundle:StudioBundle,filter:ReviewFilter,topic:string,prioritize:boolean){
 const rows=bundle.report.results.map((c,index)=>({index,case:c,verdict:bundle.review.cases[index].verdict,missingMarkers:c.markers.filter(m=>!m.present).length}));
 const selected=rows.filter(r=>(topic==="all"||r.case.topic===topic)&&(filter==="all"||filter==="missing-markers"&&r.case.transport==="valid"&&r.missingMarkers>0||r.verdict===filter));
 if(prioritize){
   const priority=(r:typeof rows[number])=>r.verdict==="critical-failure"?0:r.verdict==="technical-failure"?1:r.verdict==="fail"?2:r.verdict==="pending"&&r.missingMarkers>0?3:r.verdict==="pending"?4:5;
   selected.sort((a,b)=>priority(a)-priority(b)||a.index-b.index);
 }
 return selected;
}
export function reviewProgress(bundle:StudioBundle){
 const pending=bundle.review.cases.filter(c=>c.verdict==="pending").length;
 const technical=bundle.review.cases.filter(c=>c.verdict==="technical-failure").length;
 return {total:bundle.report.caseCount,pending,technical,manuallyReviewed:bundle.report.caseCount-pending-technical};
}
/** Recurrence across distinct opened report hashes of the same suite, prompt
 * and declared model identity. Counts are descriptive, not independent trials. */
export function recurringReviewIssues(bundles:StudioBundle[],selected:StudioBundle){
 const seen=new Set<string>();
 const group=bundles.filter(b=>{
   if(b.report.suite!==selected.report.suite||b.report.fingerprint!==selected.report.fingerprint||b.report.model!==selected.report.model||
    !selected.modelDigest||b.modelDigest!==selected.modelDigest||JSON.stringify(b.report.prompt)!==JSON.stringify(selected.report.prompt)||seen.has(b.review.reportHash))return false;
   seen.add(b.review.reportHash);return true;
 });
 const cases=selected.report.results.map((c,i)=>{
   const verdicts=group.map(b=>b.review.cases[i].verdict);
   const count=(v:string)=>verdicts.filter(x=>x===v).length;
   const failed=count("fail"),critical=count("critical-failure"),technical=count("technical-failure");
   return {id:c.id,topic:c.topic,failed,critical,technical,pending:count("pending"),passed:count("pass"),issueCount:failed+critical+technical};
 }).filter(c=>c.issueCount>=2).sort((a,b)=>b.critical-a.critical||b.issueCount-a.issueCount||a.id.localeCompare(b.id));
 return {runs:group.length,cases};
}
export function reviewHandoff(bundle:StudioBundle,manifest:Manifest,index:number){
 if(bundle.report.suite!==manifest.suite||bundle.report.fingerprint!==manifest.fingerprint||!Number.isInteger(index)||index<0||index>=manifest.cases.length||
 JSON.stringify(bundle.report.prompt)!==JSON.stringify(manifest.prompts.find(p=>p.id===bundle.report.prompt.id)))return null;
 const c=manifest.cases[index],r=bundle.report.results[index];
 return r?.id===c.id&&r.topic===c.topic?c.handoff:null;
}
