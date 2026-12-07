import {localOnly} from "@/lib/server/local-only";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {readModelInventory} from "@/lib/server/ai-model-inventory";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
let running=false;
export async function GET(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 if(isPreviewMode()||process.env.FINANCEOS_LOCAL_MODEL_ENABLED!=="1")return Response.json({error:"Kontrola lokální služby není povolena."},{status:403,headers});
 if(running)return Response.json({error:"Kontrola již probíhá."},{status:409,headers});
 running=true;
 try{return Response.json(await readModelInventory(fetch,request.signal),{headers});}
 catch{return Response.json({error:"Seznam lokálních modelů nelze bezpečně načíst."},{status:502,headers});}
 finally{running=false;}
}
