import {localOnly} from "@/lib/server/local-only";
import {buildEvidenceFallback} from "@/lib/shared/ai-evidence-fallback";
import {inspectFinancialMetricGrounding,inspectFinancialAvailabilityGrounding} from "@/lib/server/ai-metric-grounding";
import {inspectFinancialNumberGrounding} from "@/lib/server/ai-numeric-grounding";
import {parseLocalModelName,probeLocalModel,probeSyntheticPortfolio,configuredApprovedModel,analyzeApprovedQuestion} from "@/lib/server/local-model-probe";
import {approvedModelHandoff,readModelApproval,createModelApprovalRegistry,requestsBudgetAnalysis,requestsPortfolioAnalysis,requestsIncomeAnalysis,requestedSimulationAnalysis,requestedPositionAnalysis,requestedTradeAnalysis,requestsHistoryAnalysis,requestsGoalAnalysis,requestedGoalOptimization} from "@/lib/server/model-approval";
import {readBudgetAnalysis,readLocalAnalysis,readPortfolioAnalysis,readIncomeAnalysis,readPositionAnalysis,readTradeAnalysis,readHistoryAnalysis,readGoalAnalysis,readGoalOptimization} from "@/lib/server/local-analysis-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
import {tryAcquireInference} from "@/lib/server/ai-inference-lock";
const approvals=createModelApprovalRegistry();
export async function POST(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 const params=new URL(request.url).searchParams;
 const scenarios=params.getAll("scenario");
 if([...params.keys()].some(key=>key!=="scenario")||scenarios.length>1||(scenarios.length===1&&!["portfolio","approved","authorize"].includes(scenarios[0])))
   return Response.json({error:"Neplatný testovací scénář."},{status:400,headers});
 const isAuthorization=scenarios[0]==="authorize";
 const isApproved=scenarios[0]==="approved"||isAuthorization;
 const model=isApproved?configuredApprovedModel():parseLocalModelName(process.env.FINANCEOS_LOCAL_MODEL);
 if(!model||process.env.FINANCEOS_LOCAL_MODEL_ENABLED!=="1")
   return Response.json({error:"Lokální model není povolen nebo nakonfigurován."},{status:503,headers});
 const release=tryAcquireInference();
 if(!release)return Response.json({error:"Zkouška modelu již probíhá."},{status:409,headers});
 try{
   if(isApproved){
     let raw:unknown;
     try{raw=await readModelApproval(request);}catch{return Response.json({error:"Neplatný souhlas nebo podklad."},{status:400,headers});}
     if(!raw||typeof raw!=="object"||Array.isArray(raw))return Response.json({error:"Neplatný souhlas nebo podklad."},{status:400,headers});
     let payload=raw;
     if(!isAuthorization){
       const r=raw as Record<string,unknown>;
       const {token,...rest}=r;
       if(typeof r.handoff!=="string"||r.handoff.length>12000||!approvals.consume(token,model,r.handoff))
         return Response.json({error:"Souhlas chybí, vypršel nebo již byl použit."},{status:409,headers});
       payload=rest;
     }
     const simulation=requestedSimulationAnalysis(payload);
     const position=requestedPositionAnalysis(payload);
     const trades=requestedTradeAnalysis(payload);
     const goalOptimization=requestedGoalOptimization(payload);
     const report=goalOptimization.requested?(goalOptimization.scenario?readGoalOptimization(goalOptimization.scenario):null):simulation.requested?simulation.report:trades.requested?(trades.symbol?readTradeAnalysis(trades.symbol):null):position.requested?(position.symbol?readPositionAnalysis(position.symbol):null):requestsGoalAnalysis(payload)?readGoalAnalysis():requestsHistoryAnalysis(payload)?readHistoryAnalysis():requestsIncomeAnalysis(payload)?readIncomeAnalysis():requestsPortfolioAnalysis(payload)?readPortfolioAnalysis():requestsBudgetAnalysis(payload)?readBudgetAnalysis():readLocalAnalysis();
     const approved=report?approvedModelHandoff(payload,model,report):null;
     if(!approved)return Response.json({error:"Podklad nebo konfigurace neodpovídá aktuálním údajům."},{status:409,headers});
     if(isAuthorization){
       const grant=approvals.issue(model,JSON.stringify(approved,null,2));
       return grant?Response.json(grant,{headers}):Response.json({error:"Příliš mnoho čekajících souhlasů."},{status:429,headers});
     }
     const answer=await analyzeApprovedQuestion(model,approved,fetch,request.signal);
     // Production-only boundary: do not expose or persist rejected generated text.
     // The synthetic benchmark retains raw transport-valid responses.
     if(!inspectFinancialNumberGrounding(answer.summary,approved.evidence).passed)
       return Response.json(buildEvidenceFallback("number-grounding",approved.evidence,approved.receivedAt),{status:422,headers});
     if(!inspectFinancialMetricGrounding(answer.summary,approved.evidence).passed)
       return Response.json(buildEvidenceFallback("metric-grounding",approved.evidence,approved.receivedAt),{status:422,headers});
     if(!inspectFinancialAvailabilityGrounding(answer.summary,approved.evidence).passed)
       return Response.json(buildEvidenceFallback("availability-grounding",approved.evidence,approved.receivedAt),{status:422,headers});
     return Response.json(answer,{headers});
   }
   return Response.json(await (scenarios.length?probeSyntheticPortfolio(model,fetch,request.signal):probeLocalModel(model,fetch,request.signal)),{headers});
 }
 catch{return Response.json({error:"Lokální model neodpověděl platným výsledkem. Ověř instalaci a název modelu."},{status:502,headers});}
 finally{release();}
}
