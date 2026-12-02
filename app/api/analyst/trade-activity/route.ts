import {localOnly} from "@/lib/server/local-only";
import {getDb} from "@/lib/server/db";
import {readTradeActivity} from "@/lib/server/trade-activity";
import {parseLocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 const period=parseLocalAnalysisPeriod(request.url);
 if(period===null)return Response.json({error:"Neplatné období."},{status:400,headers});
 try{return Response.json(readTradeActivity(getDb(),new Date().toISOString().slice(0,7),period),{headers});}
 catch{return Response.json({error:"Investiční aktivitu se nepodařilo sestavit."},{status:500,headers});}
}
