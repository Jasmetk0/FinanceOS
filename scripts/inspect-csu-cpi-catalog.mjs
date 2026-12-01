import {pathToFileURL} from "node:url";

const ROOT="https://data.csu.gov.cz/api/katalog/v1/sady/CEN0101H";
const ENDPOINTS=Object.freeze([["dataset",ROOT],["indicators",ROOT+"/ukazatele"],["dimensions",ROOT+"/dimenze"],["selections",ROOT+"/vybery"]]);
const LIMIT=512*1024;
async function readJson(response){
 if(!response.body||!/^(application\/json|application\/[^;]+\+json)(?:\s*;|$)/i.test(response.headers.get("content-type")??""))throw Error("Not JSON");
 const size=response.headers.get("content-length");
 if(size!==null&&Number(size)>LIMIT){await response.body.cancel();throw Error("Too large");}
 const reader=response.body.getReader();
 const decoder=new TextDecoder("utf-8",{fatal:true});let bytes=0,body="";
 try{
   for(;;){
     const {done,value}=await reader.read();if(done)break;
     bytes+=value.byteLength;if(bytes>LIMIT)throw Error("Too large");
     body+=decoder.decode(value,{stream:true});
   }
   body+=decoder.decode();
   return JSON.parse(body);
 }catch(error){try{await reader.cancel();}catch{}throw error;}
 finally{reader.releaseLock();}
}
// Only public metadata, not arbitrary response bodies. This is discovery,
// not a production schema validator or a CPI rate importer.
function summarize(value){
 const seen=new Set(),matches=[];
 let visited=0;
 function walk(v,depth){
   if(depth>12||++visited>10000||!v||typeof v!=="object")return;
   if(Array.isArray(v)){for(const x of v)walk(x,depth+1);return;}
   const record={};
   for(const [k,x] of Object.entries(v)){
     if(/^(kod|code|id|nazev|name|label|verze|version|kodDimenze|kodUkazatele|kodPolozky|sadaKod|typ|type|jednotka|unit)$/i.test(k)&&
       (typeof x==="string"&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x)||typeof x==="number"&&Number.isFinite(x)))record[k]=x;
   }
   if(Object.keys(record).length&&matches.length<100){
     const key=JSON.stringify(record);if(!seen.has(key)){seen.add(key);matches.push(record);}
   }
   for(const x of Object.values(v))walk(x,depth+1);
 }
 walk(value,0);
 return {shape:Array.isArray(value)?"array":typeof value==="object"&&value!==null?"object":"scalar",rootKeys:value&&typeof value==="object"&&!Array.isArray(value)?Object.keys(value).slice(0,40):[],metadata:matches};
}
export async function inspectCsuCpiCatalog({fetchImpl=fetch,now=()=>new Date()}={}){
 const checkedAt=now().toISOString(),results=[];
 for(const [kind,url] of ENDPOINTS){
   let httpStatus=null,transportFailed=false;
   try{
     let response;
     try{response=await fetchImpl(url,{method:"GET",headers:{accept:"application/json","Accept-Language":"cs"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});}
     catch(error){transportFailed=true;throw error;}
     httpStatus=response.status;
     if(!response.ok){await response.body?.cancel();throw Error("HTTP failure");}
     const value=await readJson(response);
     if(!value||typeof value!=="object")throw Error("Unexpected metadata");
     results.push({kind,httpStatus,status:"metadata-received",...summarize(value)});
   }catch{
     results.push({kind,httpStatus,status:transportFailed?"network-error":httpStatus!==null&&httpStatus>=400?"http-error":"validation-error"});
   }
 }
 return {format:"financeos-csu-cpi-catalog-v1",checkedAt,dataset:"CEN0101H",indicator:"6134J06",results};
}
export function catalogExitCode(report){return report.results.length===ENDPOINTS.length&&report.results.every(r=>r.status==="metadata-received")?0:1;}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==2){console.error("Usage: node scripts/inspect-csu-cpi-catalog.mjs");process.exitCode=2;}
 else{const report=await inspectCsuCpiCatalog();console.log(JSON.stringify(report,null,2));process.exitCode=catalogExitCode(report);}
}
