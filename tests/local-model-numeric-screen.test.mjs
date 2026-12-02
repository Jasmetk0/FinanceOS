import test from "node:test";
import assert from "node:assert/strict";
import {screenApprovedModelNumbers,screenApprovedModelNumericContext,UnsupportedModelNumberError} from "../lib/shared/local-model-numeric-screen.ts";
import {analyzeApprovedQuestion} from "../lib/server/local-model-probe.ts";
const evidence=[{id:"concentration",detail:"Největší pozice: 40 %. Tři největší: 85,5 %."},{id:"cashflow",detail:"Zůstatek 12 345,60 Kč; změna −2,5 %. 3 z 5 účtů."}];
test("literal screen preserves exact Czech values, units and signs",()=>{
 for(const s of ["Největší pozice 40 procent.","Zůstatek 12345.6 CZK.","Změna -2,50 %.","3 z 5 účtů.","85,50 %","Zůstatek 12\u202f345,6 Kč","Obecný popis bez čísel."])assert.equal(screenApprovedModelNumbers(s,evidence),true,s);
 for(const s of ["41 %","40 Kč","40","12 345,61 Kč","2,5 %","−40 %","3 %","85,6 %","2026","1e9","٤٠ %","²","140 %"])assert.equal(screenApprovedModelNumbers(s,evidence),false,s);
 assert.equal(screenApprovedModelNumbers("40 %",[]),false);
 assert.equal(screenApprovedModelNumbers("40 %",[{detail:"40 Kč"}]),false);
 // Explicit non-guarantee: allowed literals can still be attributed incorrectly.
 assert.equal(screenApprovedModelNumbers("Zůstatek 40 %",evidence),true);
});
test("approved adapter blocks novel numeric literals and preserves exact payload",async()=>{
 const model="local:1";
 const handoff={receivedAt:"2026-12-02T00:00:00Z",question:{id:"risk",text:"2026"},evidence};
 const run=summary=>analyzeApprovedQuestion(model,handoff,async(url,options)=>{
   assert.equal(url,"http://127.0.0.1:11434/api/chat");
   assert.ok(JSON.parse(options.body).messages[0].content.startsWith(JSON.stringify(handoff,null,2)));
   return new Response(JSON.stringify({model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({summary,evidenceIds:["concentration","cashflow"]})}}));
 });
 assert.equal((await run("Největší pozice: 40 %.")).summary,"Největší pozice: 40 %.");
 await assert.rejects(run("Výnos portfolia: 40 %."),UnsupportedModelNumberError);
 await assert.rejects(run("2026"),UnsupportedModelNumberError);
 await assert.rejects(run("100 Kč"),UnsupportedModelNumberError);
});

test("numeric sentence context is extractive rather than a global value allowlist",()=>{
 const approved=[
  "Největší pozice: 40 %.",
  "Největší pozice: 40 %.\nTři největší: 85,5 %.",
  "Největší pozice: 40 %. Jde o evidované pozice.",
  "Zůstatek 12 345,60 Kč; změna −2,5 %.",
  "3 z 5 účtů.",
  "Obecný popis bez čísel."
 ];
 for(const s of approved)assert.equal(screenApprovedModelNumericContext(s,evidence),true,s);
 for(const s of ["Výnos portfolia: 40 %.","Největší pozice: 85,5 %.","Největší pozice: 40 %; garantovaný výnos.","Zůstatek 40 %.","Změna −2,5 %.","Největší pozice: 40 %.\nVýnos 40 %.","Největší pozice: 40 %.\u202e","Největší pozice: 40 %.\u0000","Největší pozice: 40 procent."]){
  assert.equal(screenApprovedModelNumericContext(s,evidence),false,s);
 }
 // A number-free claim or cross-sentence relationship can still be wrong.
 assert.equal(screenApprovedModelNumericContext("Největší pozice: 40 %. To zaručuje výnos.",evidence),true);
 assert.equal(screenApprovedModelNumericContext("Výnos je čtyřicet procent.",evidence),true);
});
