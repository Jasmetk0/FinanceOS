import test from "node:test";
import assert from "node:assert/strict";
import {inspectCsuCpiCatalog,catalogExitCode} from "../scripts/inspect-csu-cpi-catalog.mjs";
const now=()=>new Date("2026-12-01T10:00:00Z");
test("CPI diagnostic uses fixed public endpoints and projects metadata only",async()=>{
 const requests=[];
 const report=await inspectCsuCpiCatalog({now,fetchImpl:async(url,init)=>{
   requests.push(url);
   assert.equal(init.method,"GET");assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");
   assert.ok(init.signal instanceof AbortSignal);
   if(url.includes("/api/dotaz/"))return Response.json({class:"dataset",version:"2.0",id:["CasR"],size:[2],
     dimension:{CasR:{category:{index:{"2024":0,"2025":1},label:{"2024":"2024","2025":"2025"}}}},
     value:[2.4,2.5],secret:"NEVER_LOG_BODY"});
   return Response.json({items:[{kod:"6134J06",nazev:"Průměrná roční míra inflace",secret:"NEVER_LOG_BODY"}]});
 }});
 assert.deepEqual(requests,[...["","/ukazatele","/dimenze","/vybery"].map(s=>"https://data.csu.gov.cz/api/katalog/v1/sady/CEN0101H"+s),"https://data.csu.gov.cz/api/dotaz/v1/data/vybery/CEN0101HT01"]);
 assert.equal(catalogExitCode(report),0);
 assert.equal(report.results[4].status,"table-received");
 assert.deepEqual(report.results[4].table.values,{length:2,items:[2.4,2.5]});
 assert.deepEqual(report.results[4].table.dimensions[0].index,{length:2,items:{"2024":0,"2025":1}});
 assert.deepEqual(report.results[0].metadata,[{kod:"6134J06",nazev:"Průměrná roční míra inflace"}]);
 assert.ok(!JSON.stringify(report).includes("NEVER_LOG_BODY"));
});
test("CPI diagnostic isolates HTTP network invalid JSON and oversized responses",async()=>{
 let i=0;
 const report=await inspectCsuCpiCatalog({now,fetchImpl:async()=>{
   switch(i++){
     case 0:return new Response("PRIVATE_HTML",{status:503});
     case 1:throw Error("PRIVATE_EXCEPTION");
     case 2:return new Response("{bad",{headers:{"content-type":"application/json"}});
     default:return new Response(JSON.stringify({data:"x".repeat(513*1024)}),{headers:{"content-type":"application/json"}});
   }
 }});
 assert.deepEqual(report.results.map(r=>r.status),["http-error","network-error","validation-error","validation-error","validation-error"]);
 assert.equal(catalogExitCode(report),1);
 assert.ok(!JSON.stringify(report).includes("PRIVATE_"));
});
