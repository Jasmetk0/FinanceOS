import assert from "node:assert/strict";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {ISHARES_FEEDS,isharesAlternateSourceUrls,parseIsharesHoldingsWorkbook,parseIsharesHoldingsCsv,fetchIsharesHoldings} from "../lib/xray/auto-ishares.ts";
import {isharesWorkbookCsv} from "../lib/xray/ishares-workbook.ts";
import {parseDelimited} from "../lib/xray/import.ts";
const MAX=8*1024*1024,output=process.env.CSPX_EVIDENCE_DIR;
assert.ok(output);
await mkdir(output,{recursive:true});
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const summary=rows=>({
 asOf:[...new Set(rows.map(r=>r.asOf))],rows:rows.length,
 stockRows:rows.filter(r=>r.kind==="stock").length,
 otherRows:rows.filter(r=>r.kind==="other").length,
 weightPct:rows.reduce((n,r)=>n+r.weightPct,0),
 identityUnknown:rows.every(r=>r.securityIsin===null&&r.securitySedol===null&&r.issuerLocation===undefined),
 stockNamesKnown:rows.filter(r=>r.kind==="stock").every(r=>!!r.securitySymbol&&!!r.securityName),
});
async function capture(url,init,records){
 const r=await fetch(url,init);
 const record={url,status:r.status,contentType:r.headers.get("content-type"),redirected:r.redirected,responseUrl:r.url};
 records.push(record);
 assert.equal(r.url,url,"Unexpected URL");assert.equal(r.redirected,false);
 if(Number(r.headers.get("content-length"))>MAX){await r.body?.cancel();throw Error("Oversize Content-Length");}
 assert.ok(r.body);
 const reader=r.body.getReader(),parts=[];let length=0,done=false;
 try{
  while(true){
   const chunk=await reader.read();
   if(chunk.done){done=true;break;}
   length+=chunk.value.length;if(length>MAX)throw Error("Oversize actual stream");
   parts.push(chunk.value);
  }
 }finally{if(!done)await reader.cancel().catch(()=>{});reader.releaseLock();}
 const bytes=Buffer.concat(parts);
 record.bytes=bytes.length;record.sha256=hash(bytes);
 if(r.status===200&&r.headers.get("content-type")?.startsWith("application/vnd.ms-excel"))
  await writeFile(output+"/"+new URL(url).searchParams.get("portfolioId")+".xml",bytes);
 const copy=new Response(bytes,{status:r.status,headers:r.headers});
 Object.defineProperty(copy,"url",{value:r.url});
 Object.defineProperty(copy,"redirected",{value:r.redirected});
 return copy;
}
const feed=ISHARES_FEEDS[0],records=[],report={sourceCommit:process.env.SOURCE_COMMIT,retained:null,live:null,otherFunds:[]};
let failed=false;
try{
 const bytes=await readFile("official-evidence/ishares-official-document.bin");
 assert.equal(bytes.length,2147721);
 assert.equal(hash(bytes),"742490234871f38bd5a4f0f9e6b014c32cdac5fa522768a5ff738ec1054d89e3");
 const rows=parseIsharesHoldingsWorkbook(new TextDecoder("utf-8",{fatal:true}).decode(bytes),feed,"CSPX");
 const result=summary(rows);
 assert.equal(result.stockRows,504);assert.equal(result.otherRows,5);assert.equal(result.rows,509);
 assert.deepEqual(result.asOf,["2026-12-10"]);
 assert.ok(Math.abs(result.weightPct-100)<1e-7);assert.equal(result.identityUnknown,true);
 assert.ok(rows.some(r=>r.securitySymbol==="BRK B"));
 assert.ok(!rows.some(r=>r.securitySymbol==="ESZ6"));
 report.retained={passed:true,sha256:hash(bytes),...result};
}catch(error){failed=true;report.retained={passed:false,error:String(error)};}
try{
 const result=await fetchIsharesHoldings(feed,"CSPX",true,(url,init)=>capture(url,init,records),{cachePolicy:"diagnostic"});
 assert.equal(result.sourceUrl,isharesAlternateSourceUrls(feed)[0]);assert.equal(result.cached,false);
 const evidence=summary(result.rows);
 assert.ok(evidence.stockRows>=450);assert.ok(evidence.weightPct>=98-1e-7&&evidence.weightPct<=100+1e-7);
 assert.equal(evidence.identityUnknown,true);
 report.live={passed:true,sourceUrl:result.sourceUrl,...evidence,requests:records};
}catch(error){failed=true;report.live={passed:false,error:String(error),requests:records};}
// These nine URLs were individually clicked on official issuer pages by the
// reviewer. This diagnostic does NOT add them to the production allowlist.
const download=id=>"https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId="+id+"&targetSite=ishares-uk&userType=individual";
const reviewedIds=new Set(["296576","251920","297617","319084","251911","253741","251882","251850","264659"]);
const decode=s=>s.replace(/&(amp|lt|gt|quot|apos);/g,(_,x)=>({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"}[x]));
function observedIdentity(xml,expectedIsin){
 function sheet(name){
  const escaped=name.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&");
  const all=[...xml.matchAll(new RegExp('<ss:Worksheet ss:Name="'+escaped+'">([\\s\\S]*?)</ss:Worksheet>',"g"))];
  assert.equal(all.length,1,"unique observed sheet "+name);return all[0][1];
 }
 function cells(row){return [...row.matchAll(/<ss:Data ss:Type="String">([^<]*)<\/ss:Data>/g)].map(m=>decode(m[1]).trim());}
 const header=cells(sheet("Fund Header"))[0];
 const rows=[...sheet("Key Facts").matchAll(/<ss:Row[^>]*>([\s\S]*?)<\/ss:Row>/g)].map(m=>cells(m[1]));
 function value(key){const matches=rows.filter(r=>r[0]===key);assert.equal(matches.length,1,key);assert.ok(matches[0][1]);return matches[0][1];}
 const actualIsin=value("ISIN");assert.equal(actualIsin,expectedIsin);
 return {isin:expectedIsin,fundName:header,benchmark:value("Benchmark Index"),currency:value("Base Currency"),income:value("Use of Income")};
}
for(const other of ISHARES_FEEDS.slice(1)){
 assert.ok(reviewedIds.has(other.productId));
 const requests=[];
 try{
  const r=await capture(download(other.productId),{signal:AbortSignal.timeout(20000),redirect:"manual",credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",headers:{Accept:"application/vnd.ms-excel","User-Agent":"FinanceOS-Portfolio-XRay/1.0"}},requests);
  assert.equal(r.status,200);assert.equal(r.headers.get("content-type")?.split(";")[0],"application/vnd.ms-excel");
  const xml=await r.text(),identity=observedIdentity(xml,other.isin);
  const csv=isharesWorkbookCsv(xml,identity);
  const rows=parseIsharesHoldingsCsv(csv,other,other.isin,true);
  const parsed=parseDelimited(csv,",").slice(2);
  report.otherFunds.push({isin:other.isin,productId:other.productId,validated:true,identity,
   sourceRows:parsed.length,publishedWeight:parsed.reduce((n,r)=>n+Number(r[5]),0),
   positiveValue:parsed.reduce((n,r)=>n+Math.max(0,Number(r[4])),0),
   negativeValue:parsed.reduce((n,r)=>n+Math.max(0,-Number(r[4])),0),
   ...summary(rows),requests});
 }catch(error){report.otherFunds.push({isin:other.isin,productId:other.productId,validated:false,error:String(error),requests});}
}
await writeFile(output+"/report.json",JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report,null,2));
if(failed)process.exitCode=1;
