import {localOnly} from "@/lib/server/local-only";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {readModelApproval} from "@/lib/server/model-approval";
import {parseBenchmarkRequest,runBenchmarkCase,BenchmarkModelChanged} from "@/lib/server/ai-benchmark-case";
import {tryAcquireInference} from "@/lib/server/ai-inference-lock";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function POST(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 if(isPreviewMode()||process.env.FINANCEOS_LOCAL_MODEL_ENABLED!=="1")return Response.json({error:"Benchmark není povolen."},{status:403,headers});
 let raw:unknown;try{raw=await readModelApproval(request);}catch{return Response.json({error:"Neplatný požadavek."},{status:400,headers});}
 const input=parseBenchmarkRequest(raw);
 if(!input)return Response.json({error:"Neplatný testovací scénář."},{status:400,headers});
 const release=tryAcquireInference();if(!release)return Response.json({error:"Model již pracuje."},{status:409,headers});
 try{return Response.json(await runBenchmarkCase(input,fetch,request.signal),{headers});}
 catch(e){return Response.json({error:e instanceof BenchmarkModelChanged?"Model nebo jeho digest se změnil. Obnov seznam.":"Benchmark nelze dokončit."},{status:e instanceof BenchmarkModelChanged?409:502,headers});}
 finally{release();}
}
