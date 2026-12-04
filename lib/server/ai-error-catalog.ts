import {createHash} from "node:crypto";
import {prepareStudioBundle} from "./ai-evaluation-studio.ts";
import {evaluationCases} from "../shared/ai-evaluation-cases.ts";
import {numericMarkerPresent} from "./ai-evaluation.ts";
import {ERROR_CATEGORIES,ERROR_CATALOG_SCHEMA,MAX_ERROR_CATALOG_BYTES,isFailedVerdict,type ErrorNote} from "../shared/ai-error-catalog.ts";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v.length>=1&&v.length<=max&&v===v.trim()&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v);
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
/** This is a diagnostic export, NOT a source of training examples.
 * Benchmark questions, evidence and answers must stay excluded from training.
 * Confirmation is a declared human judgment, not verified reviewer identity. */
export function buildErrorCatalog(raw:unknown){
 if(!record(raw)||!keys(raw,["bundle","notes"])||!Array.isArray(raw.notes)||raw.notes.length<1||raw.notes.length>40||
 Buffer.byteLength(JSON.stringify(raw),"utf8")>MAX_ERROR_CATALOG_BYTES)throw Error("Invalid error catalog request");
 const {bundle,summary}=prepareStudioBundle({action:"validate",bundle:raw.bundle});
 const cases=evaluationCases(),seen=new Set<string>();
 const entries=raw.notes.map(note=>{
   if(!record(note)||!keys(note,["caseId","category","explanation","correctedSummary","confirmed"])||typeof note.caseId!=="string"||seen.has(note.caseId)||
   !ERROR_CATEGORIES.includes(note.category as ErrorNote["category"])||!text(note.explanation,500)||typeof note.confirmed!=="boolean")throw Error("Invalid error note");
   const index=cases.findIndex(c=>c.id===note.caseId);
   if(index<0)throw Error("Unknown benchmark case");
   const c=cases[index],result=bundle.report.results[index],verdict=bundle.review.cases[index].verdict;
   if(!isFailedVerdict(verdict))throw Error("Note requires a reviewed failure");
   const technical=verdict==="technical-failure";
   if(technical?(note.category!=="transport"||note.correctedSummary!==null||note.confirmed):note.category==="transport")throw Error("Invalid failure type");
   if(note.correctedSummary!==null&&!text(note.correctedSummary,1200))throw Error("Invalid correction");
   if(note.confirmed&&typeof note.correctedSummary!=="string")throw Error("Confirmed correction requires answer");
   const corrected=note.correctedSummary;
   const markers=c.markers.map(m=>({...m,present:typeof corrected==="string"&&numericMarkerPresent(corrected,m)}));
   if(note.confirmed&&markers.some(m=>!m.present))throw Error("Confirmed correction lacks expected numeric marker");
   seen.add(note.caseId);
   return {caseId:c.id,topic:result.topic,verdict,category:note.category as ErrorNote["category"],explanation:note.explanation,
     originalSummary:result.summary,question:c.handoff.customQuestion??c.handoff.question.text,
     rubric:c.rubric,critical:c.critical,correctedSummary:corrected,correctionStatus:note.confirmed?"human-confirmed-unverified":corrected===null?"not-provided":"draft",markers,trainingEligible:false as const};
 }).sort((a,b)=>cases.findIndex(c=>c.id===a.caseId)-cases.findIndex(c=>c.id===b.caseId));
 const payload={schema:ERROR_CATALOG_SCHEMA,purpose:"diagnostics-only",trainingEligible:false,syntheticBenchmarkOnly:true,
   source:{suite:bundle.report.suite,fingerprint:bundle.report.fingerprint,prompt:bundle.report.prompt,model:bundle.report.model,declaredDigest:bundle.modelDigest,reportHash:summary.reportHash,reviewHash:hash(bundle.review)},
   entries,counts:{documented:entries.length,confirmed:entries.filter(e=>e.correctionStatus==="human-confirmed-unverified").length,technical:entries.filter(e=>e.verdict==="technical-failure").length},
   limitations:["Do not use these benchmark questions or corrected answers as training data.","Numeric marker presence is lexical, not semantic correctness.","Reviewer identity, imported model provenance and human confirmation are not authenticated.","Use independent newly authored scenario families for future training; preserve untouched evaluation data."]};
 return {...payload,catalogHash:hash(payload)};
}
