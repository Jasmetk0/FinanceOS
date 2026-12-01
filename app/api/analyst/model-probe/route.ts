import {localOnly} from "@/lib/server/local-only";
import {parseLocalModelName,probeLocalModel,probeSyntheticPortfolio,configuredApprovedModel,analyzeApprovedQuestion} from "@/lib/server/local-model-probe";
import {approvedModelHandoff,readModelApproval} from "@/lib/server/model-approval";
import {readLocalAnalysis} from "@/lib/server/local-analysis-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
let running=false;
export async function POST(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 const params=new URL(request.url).searchParams;
 const scenarios=params.getAll("scenario");
 if([...params.keys()].some(key=>key!=="scenario")||scenarios.length>1||(scenarios.length===1&&!["portfolio","approved"].includes(scenarios[0])))
   return Response.json({error:"Neplatný testovací scénář."},{status:400,headers});
 const isApproved=scenarios[0]==="approved";
 const model=isApproved?configuredApprovedModel():parseLocalModelName(process.env.FINANCEOS_LOCAL_MODEL);
 if(!model||process.env.FINANCEOS_LOCAL_MODEL_ENABLED!=="1")
   return Response.json({error:"Lokální model není povolen nebo nakonfigurován."},{status:503,headers});
 if(running)return Response.json({error:"Zkouška modelu již probíhá."},{status:409,headers});
 running=true;
 try{
   if(isApproved){
     let raw:unknown;
     try{raw=await readModelApproval(request);}catch{return Response.json({error:"Neplatný souhlas nebo podklad."},{status:400,headers});}
     const approved=approvedModelHandoff(raw,model,readLocalAnalysis());
     if(!approved)return Response.json({error:"Podklad nebo konfigurace neodpovídá aktuálním údajům."},{status:409,headers});
     return Response.json(await analyzeApprovedQuestion(model,approved,fetch,request.signal),{headers});
   }
   return Response.json(await (scenarios.length?probeSyntheticPortfolio(model,fetch,request.signal):probeLocalModel(model,fetch,request.signal)),{headers});
 }
 catch{return Response.json({error:"Lokální model neodpověděl platným výsledkem. Ověř instalaci a název modelu."},{status:502,headers});}
 finally{running=false;}
}
