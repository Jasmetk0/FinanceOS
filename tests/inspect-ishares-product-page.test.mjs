import test from "node:test";
import assert from "node:assert/strict";
import {CSPX_PAGE,inspectIsharesProductPage} from "../scripts/inspect-ishares-product-page.mjs";
import {ISHARES_FEEDS} from "../lib/xray/auto-ishares.ts";
const feed=ISHARES_FEEDS[0];
const html=body=>new Response(body,{headers:{"content-type":"text/html; charset=utf-8"}});
test("product page diagnostic uses fixed URL and exact link evidence only",async()=>{
 let calls=0;
 const r=await inspectIsharesProductPage({fetchImpl:async(url,init)=>{
  calls++;assert.equal(url,CSPX_PAGE);assert.equal(init.redirect,"manual");assert.equal(init.credentials,"omit");
  return html('<p>'+feed.isin+'</p><a href="'+new URL(feed.url).pathname+'">CSV</a><p>PRIVATE_BODY</p>');
 }});
 assert.equal(calls,1);assert.equal(r.status,"advertised");assert.equal(r.httpStatus,200);
 assert.ok(!JSON.stringify(r).includes("PRIVATE_BODY"));
 const bad=await inspectIsharesProductPage({fetchImpl:async()=>html(feed.isin+'<a href="'+feed.url+'?different=1">CSV</a>')});
 assert.equal(bad.status,"not-confirmed");assert.equal(bad.knownCsvLinkPresent,false);
});
test("product page diagnostic refuses redirects and oversized streams",async()=>{
 const redirected=await inspectIsharesProductPage({fetchImpl:async()=>new Response(null,{status:302,headers:{location:"https://example.invalid"}})});
 assert.equal(redirected.status,"http-or-url-error");assert.equal(redirected.httpStatus,302);
 let cancelled=false;
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(4*1024*1024+1));},cancel(){cancelled=true;}});
 const large=await inspectIsharesProductPage({fetchImpl:async()=>new Response(stream,{headers:{"content-type":"text/html"}})});
 assert.equal(large.status,"validation-error");assert.equal(cancelled,true);
});
