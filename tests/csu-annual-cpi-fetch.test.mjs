import test from "node:test";
import assert from "node:assert/strict";
import {fetchCsuAnnualCpi,CSU_ANNUAL_CPI_URL} from "../lib/server/csu-annual-cpi-fetch.mjs";
const now=()=>new Date("2026-12-01T10:00:00Z");
function fixture(){
  return {
    class:"dataset",version:"2.0",source:"DataStat – databáze ČSÚ",
    updated:"2026-01-13T08:00Z",id:["Uz0","CasR","IndicatorType"],size:[1,29,1],
    dimension:{
      Uz0:{category:{index:{CZ:0}}},
      CasR:{category:{index:Object.fromEntries(Array.from({length:29},(_,i)=>[String(2025-i),i]))}},
      IndicatorType:{category:{index:{"6134J06":0},unit:{"6134J06":{symbol:"%",decimals:1}}}}
    },
    value:[2.5,2.4,10.7,15.1,3.8,3.2,2.8,2.1,2.5,0.7,0.3,0.4,1.4,3.3,1.9,1.5,1,6.3,2.8,2.5,1.9,2.8,0.1,1.8,4.7,3.9,2.1,10.7,8.5],
    status:{}
  };
}
test("CPI fetch uses a fixed public endpoint and returns only normalized evidence",async()=>{
  let calls=0;
  const r=await fetchCsuAnnualCpi({now,fetchImpl:async(url,init)=>{
    calls++;assert.equal(url,CSU_ANNUAL_CPI_URL);
    assert.equal(url,"https://data.csu.gov.cz/api/dotaz/v1/data/vybery/CEN0101HT01");
    assert.equal(init.method,"GET");assert.equal(init.redirect,"error");
    assert.equal(init.credentials,"omit");assert.equal(init.cache,"no-store");
    assert.equal(init.referrerPolicy,"no-referrer");assert.equal(init.body,undefined);
    assert.deepEqual(init.headers,{accept:"application/json","Accept-Language":"cs"});
    assert.ok(init.signal instanceof AbortSignal);
    return Response.json({...fixture(),extra:"NEVER_RETURN"});
  }});
  assert.equal(calls,1);assert.equal(r.status,"ok");
  assert.equal(r.data.rows.length,29);
  assert.deepEqual(r.data.rows.at(-1),{year:2025,ratePct:2.5});
  assert.ok(!JSON.stringify(r).includes("NEVER_RETURN"));
});
test("CPI fetch refuses network errors, HTTP errors, partial responses and invalid schema",async()=>{
  const cases=[
    [async()=>{throw Error("PRIVATE_EXCEPTION");},"network-error",null],
    [async()=>new Response("PRIVATE_BODY",{status:503}),"http-error",503],
    [async()=>new Response("PRIVATE_BODY",{status:206}),"validation-error",206],
    [async()=>new Response("PRIVATE_BODY"),"validation-error",200],
    [async()=>new Response("{bad",{headers:{"content-type":"application/json"}}),"validation-error",200],
    [async()=>Response.json({...fixture(),status:{"0":"flagged"}}),"validation-error",200],
    [async()=>{const p=fixture();p.updated="2026-12-01T11:00Z";return Response.json(p);},"validation-error",200],
    [async()=>{const p=fixture();p.size[1]=28;delete p.dimension.CasR.category.index["2025"];for(const y of Object.keys(p.dimension.CasR.category.index))p.dimension.CasR.category.index[y]--;p.value.shift();return Response.json(p);},"validation-error",200]
  ];
  for(const [fetchImpl,status,httpStatus] of cases){
    const r=await fetchCsuAnnualCpi({now,fetchImpl});
    assert.deepEqual(r,{status,httpStatus,checkedAt:now().toISOString()});
  }
});
test("CPI fetch bounds actual streamed bytes even with misleading content length",async()=>{
  let cancelled=false;
  const stream=new ReadableStream({
    start(controller){controller.enqueue(new Uint8Array(512*1024+1));},
    cancel(){cancelled=true;}
  });
  const r=await fetchCsuAnnualCpi({now,fetchImpl:async()=>new Response(stream,{headers:{"content-type":"application/json","content-length":"10"}})});
  assert.equal(r.status,"validation-error");assert.equal(cancelled,true);
});
test("CPI fetch rejects oversized advertised length before reading",async()=>{
  let cancelled=false;
  const stream=new ReadableStream({cancel(){cancelled=true;}});
  const r=await fetchCsuAnnualCpi({now,fetchImpl:async()=>new Response(stream,{headers:{"content-type":"application/json","content-length":"524289"}})});
  assert.equal(r.status,"validation-error");assert.equal(cancelled,true);
});
