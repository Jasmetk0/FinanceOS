import {pathToFileURL} from "node:url";
import {ISHARES_FEEDS} from "../lib/xray/auto-ishares.ts";

// One independently verified product page; no dynamic discovery or fetch of
// links found in HTML. This is diagnostic evidence, never portfolio input.
export const CSPX_PAGE="https://www.ishares.com/uk/individual/en/products/253743/ishares-core-sp-500-ucits-etf-usd-acc-fund";
const feed=ISHARES_FEEDS.find(f=>f.isin==="IE00B5BMR087");
const LIMIT=4*1024*1024;
async function boundedHtml(response){
 if(!response.body||!/^(text\/html)(?:\s*;|$)/i.test(response.headers.get("content-type")??"")){
  await response.body?.cancel().catch(()=>undefined);throw Error("Not HTML");
 }
 const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let bytes=0,html="",done=false;
 try{
  for(;;){
   const part=await reader.read();
   if(part.done){done=true;break;}
   bytes+=part.value.byteLength;if(bytes>LIMIT)throw Error("Oversized HTML");
   html+=decoder.decode(part.value,{stream:true});
  }
  return html+decoder.decode();
 }finally{if(!done)await reader.cancel().catch(()=>undefined);reader.releaseLock();}
}
export async function inspectIsharesProductPage({fetchImpl=fetch,now=()=>new Date()}={}){
 const checkedAt=now().toISOString();
 const base={checkedAt,isin:feed.isin,productId:feed.productId,httpStatus:null,identityTextPresent:false,knownCsvLinkPresent:false};
 let response;
 try{response=await fetchImpl(CSPX_PAGE,{method:"GET",redirect:"manual",credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",headers:{accept:"text/html"},signal:AbortSignal.timeout(15000)});}
 catch{return {...base,status:"network-error"};}
 const info={...base,httpStatus:response.status};
 if(response.status!==200||response.redirected||(response.url&&response.url!==CSPX_PAGE)){
  await response.body?.cancel().catch(()=>undefined);
  return {...info,status:"http-or-url-error"};
 }
 try{
  const html=await boundedHtml(response);
  // Only test presence of known literal evidence. No HTML, arbitrary URLs,
  // cookies or security-related headers are retained or printed.
  const path=new URL(feed.url).pathname;
  const identityTextPresent=html.includes(feed.isin);
  const knownCsvLinkPresent=[...html.matchAll(/\bhref\s*=\s*(["'])(.*?)\1/gi)].some(m=>m[2]===feed.url||m[2]===path);
  return {...info,identityTextPresent,knownCsvLinkPresent,status:identityTextPresent&&knownCsvLinkPresent?"advertised":"not-confirmed"};
 }catch{return {...info,status:"validation-error"};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log(JSON.stringify(await inspectIsharesProductPage(),null,2));
}
