import assert from "node:assert/strict";
import {request} from "node:http";
function raw(base,path,headers={},method="GET"){
 return new Promise((resolve,reject)=>{
  const req=request(base+path,{method,headers,timeout:15000},res=>{
   let body="";res.setEncoding("utf8");res.on("data",chunk=>body+=chunk);
   res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body}));
  });
  req.on("error",reject);req.on("timeout",()=>req.destroy(Error("Local policy timeout")));req.end();
 });
}
export async function checkLocalSecurity(base){
 const host=new URL(base).host;
 const cases=[
  ["/",{Host:"example.invalid"},403],
  ["/api/health",{Host:"example.invalid"},403],
  ["/api/export",{Host:"127.0.0.1.example.invalid"},403],
  ["/api/export",{Origin:"https://example.invalid"},403],
  ["/api/export/ai-context",{Origin:"https://example.invalid"},403],
  ["/api/export",{Origin:"http://127.0.0.1:1"},403],
  ["/api/export",{Origin:"http://localhost:"+new URL(base).port},403],
  ["/api/export",{Origin:"null"},400],
  ["/api/export",{"Sec-Fetch-Site":"cross-site"},403],
  ["/api/export",{"Sec-Fetch-Site":"same-site"},403],
  ["/api/restore",{Origin:"http://127.0.0.1:1","Content-Type":"application/json"},403,"POST"],
 ];
 for(const [path,headers,expected,method] of cases){
  const res=await raw(base,path,{Host:host,...headers},method);
  assert.equal(res.status,expected,"Local policy: "+path+" "+JSON.stringify(headers)+" "+res.body.slice(0,100));
 }
 for(const headers of [{},{Origin:base,"Sec-Fetch-Site":"same-origin"}]){
  const res=await raw(base,"/api/export",{Host:host,...headers});
  assert.equal(res.status,200,res.body.slice(0,200));
  assert.match(res.headers["cache-control"]??"",/no-store/);
  assert.equal(res.headers["x-content-type-options"],"nosniff");
  assert.equal(JSON.parse(res.body).transactions.length,0);
 }
 assert.equal((await raw(base,"/",{Host:host})).status,200);
 const ai=await raw(base,"/api/export/ai-context",{Host:host});
 assert.equal(ai.status,200);assert.match(ai.headers["cache-control"]??"",/no-store/);
 const context=JSON.parse(ai.body);assert.equal(context.schema,"financeos-ai-context-v2");
 assert.deepEqual(context.privacy.selectedSections,{transactions:false,journal:false,providerDetails:false,cashFlowLabels:false});
 assert.deepEqual(context.recentTransactions,[]);assert.deepEqual(context.investmentJournal,[]);assert.equal(context.providerCoverage,null);
 const invalid=await raw(base,"/api/export/ai-context?journal=1&journal=0",{Host:host});
 assert.equal(invalid.status,400);
 return {rejected:cases.length,allowed:4,privateExportHeaders:true,aiContextDefaultsPrivate:true};
}
