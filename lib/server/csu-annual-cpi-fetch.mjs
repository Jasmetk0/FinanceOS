import {parseCsuAnnualCpi} from "../shared/csu-annual-cpi-parser.mjs";

export const CSU_ANNUAL_CPI_URL="https://data.csu.gov.cz/api/dotaz/v1/data/vybery/CEN0101HT01";
const MAX_BYTES=512*1024;
const TIMEOUT_MS=15000;

// Never forward provider response bodies, exceptions, or user information.
async function discard(response){
  try{await response.body?.cancel();}catch{/* Already closed. */}
}

async function readBoundedJson(response){
  if(!response.body||!/^(application\/json|application\/[^;]+\+json)(?:\s*;|$)/i.test(response.headers.get("content-type")??"")){
    await discard(response);throw Error("Invalid JSON response");
  }
  const length=response.headers.get("content-length");
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES)){
    await discard(response);throw Error("Invalid response length");
  }
  const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0,body="";
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>MAX_BYTES)throw Error("Response too large");
      body+=decoder.decode(value,{stream:true});
    }
    body+=decoder.decode();
    return JSON.parse(body);
  }catch(error){
    try{await reader.cancel();}catch{/* Already closed. */}
    throw error;
  }finally{reader.releaseLock();}
}

/** Read-only, uncached fetch. Caller owns any cache, UI and consent policy.
 * Only the fixed public data endpoint is contacted, with no credentials.
 * The request deadline covers the native fetch response stream as well.
 */
export async function fetchCsuAnnualCpi({fetchImpl=fetch,now=()=>new Date()}={}){
  const checkedAt=now().toISOString();
  const fail=(status,httpStatus=null)=>({status,httpStatus,checkedAt});
  const signal=AbortSignal.timeout(TIMEOUT_MS);
  let response;
  try{
    response=await fetchImpl(CSU_ANNUAL_CPI_URL,{
      method:"GET",headers:{accept:"application/json","Accept-Language":"cs"},
      cache:"no-store",redirect:"error",credentials:"omit",referrerPolicy:"no-referrer",signal
    });
  }catch{return fail(signal.aborted?"timeout":"network-error");}
  if(!response.ok){await discard(response);return fail("http-error",response.status);}
  if(response.status!==200){await discard(response);return fail("validation-error",response.status);}
  try{
    const payload=await readBoundedJson(response);
    if(signal.aborted)return fail("timeout",response.status);
    const data=parseCsuAnnualCpi(payload,checkedAt.slice(0,10));
    // The verified table contained 1997–2025. Never accept a truncated
    // older prefix as a successful replacement for that known coverage.
    if(data.rows.at(-1).year<2025||Date.parse(data.updated)>Date.parse(checkedAt))
      return fail("validation-error",response.status);
    return {status:"ok",httpStatus:200,checkedAt,data};
  }catch{return fail(signal.aborted?"timeout":"validation-error",response.status);}
}
