import {localOnly} from "@/lib/server/local-only";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {createCsuAnnualCpiCache} from "@/lib/server/csu-annual-cpi-cache.mjs";
import {serveCsuAnnualCpi} from "@/lib/server/csu-annual-cpi-http.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const cache=createCsuAnnualCpiCache();

async function handle(request:Request){
  const blocked=localOnly(request);
  if(blocked)return blocked;
  return serveCsuAnnualCpi(request,cache,{preview:isPreviewMode()});
}
export async function GET(request:Request){return handle(request);}
export async function POST(request:Request){return handle(request);}
