import {localOnly} from "@/lib/server/local-only";
import {readFinancialView} from "@/lib/server/local-analysis-data";
import {isFinancialViewTopic} from "@/lib/shared/ai-financial-view";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const params=new URL(request.url).searchParams,topic=params.get("topic");
 if([...params].length!==1||!isFinancialViewTopic(topic))return Response.json({error:"Neplatný rozsah analýzy."},{status:400,headers});
 try{return Response.json(readFinancialView(topic),{headers});}
 catch{return Response.json({error:"Finanční podklady se nepodařilo sestavit."},{status:500,headers});}
}
