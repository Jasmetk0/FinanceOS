import {localOnly} from "@/lib/server/local-only";
import {parsePositionSymbol} from "@/lib/shared/ai-position-evidence";
import {readPositionAnalysis} from "@/lib/server/local-analysis-data";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 const params=new URL(request.url).searchParams,symbol=parsePositionSymbol(params.get("symbol"));
 if([...params].length!==1||!symbol)return Response.json({error:"Neplatný ticker."},{status:400,headers});
 try{return Response.json(readPositionAnalysis(symbol),{headers});}
 catch{return Response.json({error:"Podklady pozice nelze sestavit."},{status:500,headers});}
}
