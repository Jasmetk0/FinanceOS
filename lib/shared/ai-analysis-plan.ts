import {intentCatalog} from "./ai-intent-plan.ts";
import {validLocalQuestion,type LocalAnalysisQuestion} from "./local-analysis.ts";

export const MAX_ANALYSIS_PLAN_STEPS=3;
export const ANALYSIS_PLAN_SCHEMA="financeos-analysis-plan-v1" as const;
export type AnalysisStep={topic:LocalAnalysisQuestion;question:string};
const invalid=()=>{throw new RangeError("Invalid local analysis plan");};

/** Manual planning only. No model-created permissions, parameters, execution,
 * result reuse or implicit expansion of the user's chosen evidence scope. */
export function parseAnalysisSteps(raw:unknown):AnalysisStep[]{
 if(!Array.isArray(raw)||raw.length>MAX_ANALYSIS_PLAN_STEPS)return invalid();
 const catalog=intentCatalog();
 const result:AnalysisStep[]=[];
 const seen=new Set<string>();
 for(const item of raw){
   if(!item||typeof item!=="object"||Array.isArray(item))return invalid();
   const r=item as Record<string,unknown>;
   if(Object.keys(r).length!==2||!Object.hasOwn(r,"topic")||!Object.hasOwn(r,"question")||
      !validLocalQuestion(r.question))return invalid();
   const scope=catalog.find(t=>t.id===r.topic);
   if(!scope)return invalid();
   const key=JSON.stringify([scope.id,r.question]);
   if(seen.has(key))return invalid();
   seen.add(key);
   result.push({topic:scope.id,question:r.question});
 }
 return result;
}
export function appendAnalysisStep(steps:unknown,step:unknown):AnalysisStep[]{
 return parseAnalysisSteps([...parseAnalysisSteps(steps),step]);
}
export function moveAnalysisStep(raw:unknown,index:number,direction:-1|1):AnalysisStep[]{
 const steps=parseAnalysisSteps(raw);
 if(!Number.isInteger(index)||(direction!==-1&&direction!==1)||index<0||index>=steps.length||index+direction<0||index+direction>=steps.length)return invalid();
 [steps[index],steps[index+direction]]=[steps[index+direction],steps[index]];
 return steps;
}
export function removeAnalysisStep(raw:unknown,index:number):AnalysisStep[]{
 const steps=parseAnalysisSteps(raw);
 if(!Number.isInteger(index)||index<0||index>=steps.length)return invalid();
 return steps.filter((_,i)=>i!==index);
}
export function describeAnalysisPlan(raw:unknown){
 const steps=parseAnalysisSteps(raw),catalog=intentCatalog();
 return {schema:ANALYSIS_PLAN_SCHEMA,steps:steps.map((step,i)=>{
   const scope=catalog.find(t=>t.id===step.topic)!;
   return {...step,index:i,label:scope.label,prerequisite:scope.prerequisite};
 }),requiresIndividualApproval:true as const,executionAuthorized:false as const,semanticVerified:false as const};
}
export function openAnalysisStep(raw:unknown,index:number){
 const plan=describeAnalysisPlan(raw);
 if(!Number.isInteger(index)||index<0||index>=plan.steps.length)return invalid();
 const {topic,question,prerequisite}=plan.steps[index];
 // Never transfer ticker, assumptions, consent or previously read evidence.
 return {topic,question,prerequisite,requiresIndividualApproval:true as const,executionAuthorized:false as const};
}
