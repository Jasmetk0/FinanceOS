import assert from "node:assert/strict";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {ISHARES_FEEDS,isharesAlternateSourceUrls,fetchIsharesHoldings} from "../lib/xray/auto-ishares.ts";
const directory="public-bodies",output=process.env.CSPX_EVIDENCE_DIR;
assert.ok(output);await mkdir(output,{recursive:true});
const original=JSON.parse(await readFile(directory+"/report.json","utf8"));
const report={sourceCommit:process.env.SOURCE_COMMIT,networkRequests:0,originalRun:48860273692,funds:[]};
for(const feed of ISHARES_FEEDS){
 const approved=isharesAlternateSourceUrls(feed)[0];
 if(!approved)continue;
 const record=feed.isin===ISHARES_FEEDS[0].isin?original.live.requests.at(-1):original.otherFunds.find(x=>x.isin===feed.isin).requests[0];
 assert.equal(record.status,200);assert.equal(record.url,approved);assert.equal(record.responseUrl,approved);
 const bytes=await readFile(directory+"/"+feed.productId+".xml");
 assert.equal(bytes.length,record.bytes);assert.equal(createHash("sha256").update(bytes).digest("hex"),record.sha256);
 const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes),calls=[];
 const result=await fetchIsharesHoldings(feed,feed.isin,true,async(url,init)=>{
  calls.push(url);assert.equal(init.redirect,"manual");assert.equal(init.credentials,"omit");
  assert.equal(init.cache,"no-store");assert.equal(init.headers.Authorization,undefined);
  const response=url===feed.url?new Response("Unknown site:uk",{status:400}):new Response(text,{headers:{"content-type":record.contentType}});
  if(url!==feed.url)assert.equal(url,approved);
  Object.defineProperty(response,"url",{value:url});
  return response;
 },{cachePolicy:"diagnostic"});
 assert.deepEqual(calls,[feed.url,approved]);assert.equal(result.sourceUrl,approved);assert.equal(result.cached,false);
 const stocks=result.rows.filter(r=>r.kind==="stock").length;
 assert.equal(stocks,feed.productId==="253743"?504:168);
 assert.equal(result.rows.length,feed.productId==="253743"?509:172);
 assert.ok(result.rows.every(r=>r.fundIsin===feed.isin&&r.asOf==="2026-12-10"&&!r.securityIsin&&!r.securitySedol&&!r.issuerLocation));
 const weight=result.rows.reduce((n,r)=>n+r.weightPct,0);assert.ok(Math.abs(weight-100)<1e-7);
 report.funds.push({isin:feed.isin,sourceUrl:approved,sha256:record.sha256,asOf:result.rows[0].asOf,
  positiveRows:result.rows.length,stockRows:stocks,weightPct:weight,exactOfficialBytes:true,adapterFallback:true,passed:true});
}
assert.equal(report.funds.length,2);
console.log(JSON.stringify(report,null,2));
await writeFile(output+"/replay.json",JSON.stringify(report,null,2)+"\n");
