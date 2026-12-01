import test from "node:test";
import assert from "node:assert/strict";
import {ISHARES_FEEDS} from "../lib/xray/auto-ishares.ts";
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
 let i=0;
 const report=await inspectIsharesFeeds({feeds,now,fetchImpl:async()=>{
  switch(i++){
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
