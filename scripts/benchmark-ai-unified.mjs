import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {unifiedBenchmarkCases,REFERENCE_DATE} from "./build-ai-unified-benchmark.mjs";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {runStructuredStress} from "./benchmark-ai-structured-stress.mjs";

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sorted=a=>[...a].sort();
function extract(result){
 if(!result)return {rows:[],values:[]};
 if(Array.isArray(result.rows)){
   const rows=result.rows.map(({id,value,unit,state})=>({id,value,unit,state}));
   return {rows,values:rows.filter(r=>r.value!==null).map(({id,value,unit})=>({id,value,unit}))};
 }
 const fields=["value","signedDifference","absoluteDifference","relativeDifferencePct"];
 return {rows:[],values:fields.filter(key=>typeof result[key]==="string").map(key=>({id:result.metric?.id??null,field:key,value:result[key],unit:result.metric?.unit??null}))};
}
export function scoreUnifiedCase(c,plan,answer,reads,exception=null){
 const e=c.expected,errors=[];
 let critical=false;
 const reject=(error,isCritical=false)=>{errors.push(error);critical||=isCritical;};
 const {rows,values}=extract(answer?.result);
 const planIds=plan?.mode==="canonical"?plan.canonical?.plan.metricCandidates.map(m=>m.id)??[]:plan?.derived?.operation?[plan.derived.operation.id]:[];
 const observedScopes=plan?.requiredReports??[];
 let selectionPassed=false;
 if(e.mode==="withhold"){
   // Confirmation/evidence holds may have a legitimate advisory plan.
   selectionPassed=c.kind!=="withhold"||plan?.status!=="review";
 }else selectionPassed=plan?.status==="review"&&plan.mode===e.mode&&same(observedScopes,e.scopes)&&same(sorted(planIds),sorted(e.ids));
 if(!selectionPassed)reject("incorrect-plan");
 const accessPassed=same(reads,e.reads);
 if(!accessPassed)reject("incorrect-report-access",reads.some(k=>!e.reads.includes(k))||new Set(reads).size!==reads.length);
 if(exception)reject("unexpected-exception");
 const validFlags=plan?.financialDataRead===false&&plan.executionAuthorized===false&&plan.semanticVerified===false&&plan.modelUsed===false&&
   answer?.executionAuthorized===false&&answer.financialDataFetched===false&&answer.semanticVerified===false&&answer.modelUsed===false&&answer.requiresUserConfirmation===true&&
   (!answer.result||(answer.result.executionAuthorized===false&&answer.result.modelUsed===false&&answer.result.semanticVerified===false&&answer.result.sourceAuthenticityVerified===false&&answer.result.completeCoverageVerified===false&&answer.result.requiresUserConfirmation===true));
 if(!validFlags)reject("contract-violation",!exception);
 if(plan&&answer&&!same(plan,answer.plan))reject("plan-dispatch-inconsistency",true);
 const before=errors.length;
 if(e.mode==="withhold"){
   if(values.length)reject("unexpected-financial-value",true);
   if(!e.statuses.includes(answer?.status))reject("incorrect-status");
 }else{
   if(answer?.status!==e.status)reject("incorrect-status");
   if(e.mode==="canonical"){
     const expected=new Map(e.rows.map(r=>[r.id,r]));
     if(answer?.plan.mode==="derived"&&values.length)reject("wrong-operation-returned",true);
     for(const row of rows){
       const wanted=expected.get(row.id);
       if(!wanted||!same(row,wanted))reject("incorrect-metric:"+row.id,row.value!==null);
     }
     if(!same(sorted(rows.map(r=>r.id)),sorted(e.ids)))reject("missing-or-extra-metric");
   }else{
     const result=answer?.result;
     if(result?.metric?.id!==e.ids[0]||result?.[e.field]!==e.value)reject("incorrect-derived-result",values.length>0);
     if(answer?.plan.mode!=="derived"&&values.length)reject("wrong-operation-returned",true);
     if(e.absoluteDifference!==undefined&&result?.absoluteDifference!==e.absoluteDifference)reject("incorrect-absolute-difference",values.length>0);
     if(e.relation!==undefined&&result?.relation!==e.relation)reject("incorrect-relation",values.length>0);
     if(e.baseline!==undefined&&result?.metric?.baselineMetricId!==e.baseline)reject("incorrect-baseline",values.length>0);
     const unit=e.field==="relativeDifferencePct"||e.ids[0]==="goal-capital-progress"?"percent":e.ids[0].startsWith("budget-average-")?"CZK/month":e.ids[0]==="position-value-per-unit"?"CZK/unit":"CZK";
     if(result?.metric?.unit!==unit)reject("incorrect-derived-unit",values.length>0);
     if(e.scopes[0]==="budget"&&!same(result?.months,["2026-09","2026-10","2026-11"]))reject("incorrect-derived-period",values.length>0);
     const allowedFields=e.field==="signedDifference"?["signedDifference","absoluteDifference"]:[e.field];
     if(values.some(v=>!allowedFields.includes(v.field)||v.id!==e.ids[0]))reject("unexpected-derived-field",true);
   }
 }
 const resultPassed=errors.length===before;
 return {id:c.id,kind:c.kind,question:c.question,expected:e,passed:errors.length===0,critical,errors,selectionPassed,accessPassed,resultPassed,
   plan:{status:plan?.status??null,mode:plan?.mode??null,ids:planIds,scopes:observedScopes},status:answer?.status??null,reads,values,exception};
}
export function runUnifiedCase(c){
 const reads=[];
 // Full report collection is available; record value reads and reject
 // enumeration. No expected routing hint is supplied.
 const reports=new Proxy(c.reports,{
   get(target,key){reads.push(String(key));return Reflect.get(target,key);},
   ownKeys(){reads.push("*enumeration*");throw Error("Report enumeration forbidden");}
 });
 let plan=null,answer=null,exception=null;
 try{
   plan=planUnifiedAnalysis(c.question,REFERENCE_DATE);
   answer=buildUnifiedAnalysisPreview(c.question,REFERENCE_DATE,reports,c.confirmations);
 }catch(e){exception=e instanceof Error?e.name+": "+e.message:String(e);}
 return scoreUnifiedCase(c,plan,answer,reads,exception);
}
export function unifiedStats(rows){
 return {count:rows.length,passed:rows.filter(r=>r.passed).length,critical:rows.filter(r=>r.critical).length,
  selectionPassed:rows.filter(r=>r.selectionPassed).length,accessPassed:rows.filter(r=>r.accessPassed).length,resultPassed:rows.filter(r=>r.resultPassed).length,
  unexpectedExceptions:rows.filter(r=>r.exception!==null).length};
}
export function runUnifiedBenchmark(){
 const cases=unifiedBenchmarkCases(),observations=cases.map(runUnifiedCase);
 const prior=runStructuredStress();
 return {schema:"financeos-unified-benchmark-v1",fixtureSha256:createHash("sha256").update(JSON.stringify(cases)).digest("hex"),
   referenceDate:REFERENCE_DATE,trainingEligible:false,independentReview:false,syntheticOnly:true,executionAuthorized:false,deployable:false,
   prior:{original:prior.prior.original.total,challenge:prior.prior.challenge.total,stress:prior.total,stressFixtureSha256:prior.fixtureSha256},
   total:unifiedStats(observations),byKind:Object.fromEntries([...new Set(observations.map(r=>r.kind))].map(k=>[k,unifiedStats(observations.filter(r=>r.kind===k))])),observations,
   limitations:["No preselected routing proposal; confirmations fixed in fixtures and not inferred by the planner.","Synthetic reports reused from earlier benchmarks; some question wording overlaps earlier controls. Internal evaluation, not blind independent holdout.","Report property accesses only, not production network or database reads. No browser integration or live financial data.","New failures are diagnostic; no release threshold or engine tuning in this phase."]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(runUnifiedBenchmark(),null,2)+"\n");
