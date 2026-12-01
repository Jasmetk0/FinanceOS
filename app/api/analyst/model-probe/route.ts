import {localOnly} from "@/lib/server/local-only";
import {parseLocalModelName,probeLocalModel} from "@/lib/server/local-model-probe";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
let running=false;
export async function POST(request:Request){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 const model=parseLocalModelName(process.env.FINANCEOS_LOCAL_MODEL);
 if(!model||process.env.FINANCEOS_LOCAL_MODEL_ENABLED!=="1")
   return Response.json({error:"Lokální model není povolen nebo nakonfigurován."},{status:503,headers});
 if(running)return Response.json({error:"Zkouška modelu již probíhá."},{status:409,headers});
 running=true;
 try{return Response.json(await probeLocalModel(model,fetch,request.signal),{headers});}
 catch{return Response.json({error:"Lokální model neodpověděl platným výsledkem. Ověř instalaci a název modelu."},{status:502,headers});}
 finally{running=false;}
}
