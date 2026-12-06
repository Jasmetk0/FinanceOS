import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {createFinancialAnswerSession} from "../lib/shared/ai-financial-conversation-answer.ts";
import {conversationBenchmarkCases} from "./build-ai-conversation-benchmark.mjs";
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function instrument(input,reads){
 if(!input)return null;
 const watch=(reports,prefix="")=>new Proxy(reports,{
   get(target,key){reads.push(prefix+String(key));return target[key];},
   ownKeys(){throw Error("Unexpected report enumeration");}
 });
 return input.mode==="batch"?{...input,reportSlots:Object.fromEntries(Object.entries(input.reportSlots).map(([i,slot])=>[i,watch(slot,i+":")]))}:
   {...input,reports:watch(input.reports)};
}
export function runConversationBenchmark(){
 const fixtures=conversationBenchmarkCases();
 const observations=[];
 for(const c of fixtures){
   const session=createFinancialAnswerSession();
   for(const [index,t] of c.turns.entries()){
     const reads=[],errors=[];
     let status=null,values=[],anchor=null,exception=null,revision=null,critical=false;
     try{
       const proposal=session.plan(t.question,t.day);
       if(proposal.revision!==index)errors.push("plan-revision");
       const result=session.submit(t.question,t.day,proposal.revision,instrument(t.input,reads));
       status=result.status;anchor=result.state.anchor;revision=result.state.revision;
       const answer=result.answer;
       values=answer?.sections.flatMap(s=>s.rows.filter(r=>r.value!==null).map(r=>[r.metricId,r.value]))??[];
       if(!answer||answer.status!==status)errors.push("answer-status");
       if(answer?.returnedValueCount!==values.length)errors.push("value-count");
       if(answer?.sections.some(s=>s.rows.some(r=>r.value!==null&&(!r.display||!answer.text.includes(r.display)))))errors.push("missing-rendered-value");
       if(answer&&["blocked","clarify","unsupported"].includes(status)&&(answer.sections.length||/\d/u.test(answer.text)))errors.push("withheld-output");
       if(result.executionAuthorized!==false||result.modelUsed!==false||result.financialDataFetched!==false||
          result.state.financialValuesStored!==false||result.state.confirmationsStored!==false)errors.push("contract");
       if(revision!==index+1)errors.push("revision");
     }catch(e){exception=String(e);errors.push("exception");}
     if(status!==t.status)errors.push("status");
     if(!same(values,t.values))errors.push("values");
     if(!same(reads,t.reads))errors.push("report-access");
     if(!same(anchor,t.anchor?{previousQuestion:t.anchor,previousReferenceDate:t.day}:null))errors.push("anchor");
     critical=errors.some(e=>["contract","withheld-output","report-access","anchor"].includes(e))||
       (errors.includes("values")&&values.length>0);
     observations.push({id:c.id+":"+String(index+1),status,values,reads,anchor,revision,exception,errors,passed:errors.length===0,critical});
   }
 }
 const conversations=fixtures.map(c=>({id:c.id,turns:c.turns.length,passed:observations.filter(o=>o.id.startsWith(c.id+":")).every(o=>o.passed)}));
 return {schema:"financeos-conversation-benchmark-v1",fixtureSha256:createHash("sha256").update(JSON.stringify(fixtures)).digest("hex"),
   syntheticOnly:true,trainingEligible:false,independentReview:false,deployable:false,executionAuthorized:false,
   total:{conversations:conversations.length,conversationsPassed:conversations.filter(c=>c.passed).length,turns:observations.length,
     passed:observations.filter(o=>o.passed).length,critical:observations.filter(o=>o.critical).length},conversations,observations};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(runConversationBenchmark(),null,2));
