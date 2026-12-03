import {localOnly} from "@/lib/server/local-only";
import {readModelApproval} from "@/lib/server/model-approval";
import {parseGoalScenario} from "@/lib/shared/ai-goal-optimization";
import {readGoalOptimization} from "@/lib/server/local-analysis-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function POST(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 let raw:unknown;try{raw=await readModelApproval(request);}catch{return Response.json({error:"Neplatné předpoklady."},{status:400,headers});}
 const scenario=parseGoalScenario(raw);if(!scenario)return Response.json({error:"Neplatné předpoklady."},{status:400,headers});
 try{const report=readGoalOptimization(scenario);return report?Response.json(report,{headers}):Response.json({error:"Neplatný výpočet."},{status:400,headers});}
 catch{return Response.json({error:"Podklady cíle nelze sestavit."},{status:500,headers});}
}
