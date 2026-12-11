import test from "node:test";
import assert from "node:assert/strict";
import {ISHARES_FEEDS,fetchIsharesHoldings,isharesAlternateSourceUrls} from "../lib/xray/auto-ishares.ts";
import {inspectIsharesFeeds,diagnosticsExitCode} from "../scripts/inspect-ishares-feeds.mjs";
const now=()=>new Date("2026-11-30T12:00:00Z");
function csv(date){
 return ["Fund Holdings as of,"+date,"Ticker,Name,Asset Class,Market Value,Exchange,Location,Weight (%)",...Array.from({length:10},(_,i)=>"S"+i+",Synthetic "+i+",Equity,100,NYSE,United States,10")].join("\n");
}
test("public diagnostics validates the same strict issuer parser and reports only aggregate evidence",async()=>{
 const feeds=ISHARES_FEEDS.slice(0,2);
 const calls=[];
 const report=await inspectIsharesFeeds({feeds,now,fetchImpl:async(url,init)=>{
   calls.push(url);assert.equal(init.cache,"no-store");
   return new Response(csv("28/Nov/2026"),{status:200});
 }});
 assert.deepEqual(calls,feeds.map(f=>f.url));
 assert.equal(report.results.length,2);
 for(const row of report.results){
   assert.equal(row.status,"validated");assert.equal(row.ageDays,2);assert.equal(row.rows,10);assert.equal(row.weightPct,100);
 }
 assert.equal(diagnosticsExitCode(report),0);
 assert.ok(!JSON.stringify(report).includes("Synthetic"));
});
test("diagnostics distinguishes stale, HTTP, network and validation failures and never leaks upstream content",async()=>{
 const feeds=ISHARES_FEEDS.slice(0,4);
 const cases=new Map(feeds.flatMap((feed,index)=>[feed.url,...isharesAlternateSourceUrls(feed)].map(url=>[url,index])));
 const report=await inspectIsharesFeeds({feeds,now,fetchImpl:async(url)=>{
  assert.ok(cases.has(url),"Only approved diagnostic URLs");
  switch(cases.get(url)){
   case 0:return new Response(csv("01/Nov/2026"));
   case 1:return new Response("PRIVATE_ERROR_MARKER",{status:400});
   case 2:throw Error("PRIVATE_ERROR_MARKER");
   default:return new Response("<html>PRIVATE_ERROR_MARKER</html>");
  }
 }});
 assert.deepEqual(report.results.map(r=>r.status),["stale","http-error","network-error","validation-error"]);
 assert.deepEqual(report.results.map(r=>r.httpStatus),[200,400,null,200]);
 assert.equal(report.results[0].ageDays,29);
 assert.ok(report.results.slice(1).every(row=>row.weightPct===null&&row.rows===null));
 assert.ok(!JSON.stringify(report).includes("PRIVATE_ERROR_MARKER"));
 assert.equal(diagnosticsExitCode(report),1);
});

test("diagnostics reports the observed older or newer response without reading or changing the production cache",async()=>{
 const feed=ISHARES_FEEDS[5];
 const initial=await fetchIsharesHoldings(feed,"SYNTH",true,async()=>new Response(csv("20/Nov/2026")));
 for(const [date,status] of [["01/Nov/2026","stale"],["28/Nov/2026","validated"]]){
   let calls=0;
   const report=await inspectIsharesFeeds({feeds:[feed],now,fetchImpl:async()=>{
     calls++;return new Response(csv(date));
   }});
   assert.equal(calls,1);
   assert.equal(report.results[0].status,status);
   const cached=await fetchIsharesHoldings(feed,"SYNTH",false,async()=>{throw Error("production cache expected")});
   assert.equal(cached.cached,true);
   assert.equal(cached.fetchedAt,initial.fetchedAt);
   assert.deepEqual(cached.rows,initial.rows);
 }
 // The ordinary application still refuses a rollback.
 await assert.rejects(fetchIsharesHoldings(feed,"SYNTH",true,async()=>new Response(csv("01/Nov/2026"))),/starší datum/);
});

test("issuer diagnostic distinguishes redirects without exposing their targets",async()=>{
 const report=await inspectIsharesFeeds({feeds:[ISHARES_FEEDS[0]],fetchImpl:async()=>new Response("PRIVATE_BODY",{status:302,headers:{location:"https://example.invalid/PRIVATE_TARGET"}})});
 assert.equal(report.results[0].status,"redirect-refused");
 assert.equal(report.results[0].httpStatus,302);
 assert.ok(!JSON.stringify(report).includes("PRIVATE_"));
 assert.equal(diagnosticsExitCode(report),1);
});
