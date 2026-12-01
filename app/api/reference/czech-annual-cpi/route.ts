import {localOnly} from "@/lib/server/local-only";
import {createCsuAnnualCpiCache} from "@/lib/server/csu-annual-cpi-cache.mjs";
import {serveCsuAnnualCpi} from "@/lib/server/csu-annual-cpi-http.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const cache=createCsuAnnualCpiCache();

async function handle(request:Request){
  const blocked=localOnly(request);
  if(blocked)return blocked;
  return serveCsuAnnualCpi(request,cache,{preview:process.env.FINANCEOS_PREVIEW==="1"});
}
export async function GET(request:Request){return handle(request);}
export async function POST(request:Request){return handle(request);}
