import {localOnly} from "@/lib/server/local-only";
import {readPortfolioAnalysis} from "@/lib/server/local-analysis-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(new URL(request.url).search)return Response.json({error:"Neplatný rozsah analýzy."},{status:400,headers});
 try{return Response.json(readPortfolioAnalysis(),{headers});}
 catch{return Response.json({error:"Podklady investic se nepodařilo sestavit."},{status:500,headers});}
}
