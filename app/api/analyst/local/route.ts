import {localOnly} from "@/lib/server/local-only";
import {readLocalAnalysis} from "@/lib/server/local-analysis-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 try{
   return Response.json(readLocalAnalysis(),{headers});
 }catch{return Response.json({error:"Lokální analýzu se nepodařilo sestavit."},{status:500,headers});}
}
