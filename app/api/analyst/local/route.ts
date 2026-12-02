import {parseLocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
import {localOnly} from "@/lib/server/local-only";
import {readLocalAnalysis} from "@/lib/server/local-analysis-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 const period=parseLocalAnalysisPeriod(request.url);
 if(period===null)return Response.json({error:"Neplatné období analýzy."},{status:400,headers});
 try{
   return Response.json(readLocalAnalysis(period),{headers});
 }catch{return Response.json({error:"Lokální analýzu se nepodařilo sestavit."},{status:500,headers});}
}
