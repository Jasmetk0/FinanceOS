import test from "node:test";
import assert from "node:assert/strict";
import {createCsuAnnualCpiCache} from "../lib/server/csu-annual-cpi-cache.mjs";

function setup(){
  let time=Date.parse("2026-12-01T10:00:00Z"),calls=0;
  let mode="ok";
  const values=[8.5,10.7,2.1,3.9,4.7,1.8,0.1,2.8,1.9,2.5,2.8,6.3,1,1.5,1.9,3.3,1.4,0.4,0.3,0.7,2.5,2.1,2.8,3.2,3.8,15.1,10.7,2.4,2.5];
  const load=async({now})=>{
    calls++;
    const checkedAt=now().toISOString();
    if(mode==="fail")return {status:"network-error",httpStatus:null,checkedAt};
    if(mode==="throw")throw Error("PRIVATE_EXCEPTION");
    const rows=values.map((ratePct,i)=>({year:1997+i,ratePct}));
    const data={dataset:"CEN0101H",indicator:"6134J06",selection:"CEN0101HT01",updated:"2026-01-13T08:00Z",rows};
    if(mode==="older")data.updated="2026-01-12T08:00Z";
    if(mode==="conflict")rows.at(-1).ratePct=9.9;
    if(mode==="truncated")rows.pop();
    if(mode==="invalid")rows.at(-1).ratePct=null;
    if(mode==="revised"){data.updated="2026-02-01T08:00Z";rows.at(-1).ratePct=2.6;}
    return {status:"ok",httpStatus:200,checkedAt,data};
  };
  return {
    cache:createCsuAnnualCpiCache({load,now:()=>new Date(time),ttlMs:1000,retryMs:100}),
    advance:ms=>{time+=ms;},mode:value=>{mode=value;},calls:()=>calls
  };
}

test("CPI cache shares refreshes, respects TTL and isolates caller mutations",async()=>{
  const s=setup();
  assert.equal(s.cache.peek().status,"unavailable");
  const [a,b]=await Promise.all([s.cache.get(),s.cache.get(),s.cache.get()]);
  assert.equal(s.calls(),1);assert.equal(a.status,"fresh");assert.deepEqual(a,b);
  a.data.rows.at(-1).ratePct=99;
  assert.equal(s.cache.peek().data.rows.at(-1).ratePct,2.5);
  s.advance(999);await s.cache.get();assert.equal(s.calls(),1);
  s.advance(1);assert.equal(s.cache.peek().status,"retained");
  const renewed=await s.cache.get();assert.equal(s.calls(),2);assert.equal(renewed.status,"fresh");
  assert.notEqual(renewed.verifiedAt,b.verifiedAt);
});
test("CPI cache retains verified evidence on failure and throttles retries",async()=>{
  const s=setup(),first=await s.cache.get();
  s.advance(1000);s.mode("fail");
  const failed=await s.cache.get();
  assert.equal(failed.status,"retained");assert.equal(failed.verifiedAt,first.verifiedAt);
  assert.deepEqual(failed.data,first.data);assert.equal(failed.lastAttempt.status,"network-error");
  await s.cache.get({refresh:true});assert.equal(s.calls(),2);
  s.advance(100);s.mode("throw");
  const thrown=await s.cache.get();assert.equal(thrown.status,"retained");
  assert.ok(!JSON.stringify(thrown).includes("PRIVATE_EXCEPTION"));
  s.advance(100);s.mode("ok");assert.equal((await s.cache.get()).status,"fresh");
});
test("CPI cache rejects rollback, conflicting revisions and incomplete or invalid data",async()=>{
  const s=setup(),first=await s.cache.get();
  for(const [mode,status] of [["older","revision-rejected"],["conflict","revision-rejected"],["truncated","validation-error"],["invalid","validation-error"]]){
    s.advance(100);s.mode(mode);
    const result=await s.cache.get({refresh:true});
    assert.equal(result.status,"retained");
    assert.equal(result.lastAttempt.status,status);
    assert.deepEqual(result.data,first.data);assert.equal(result.verifiedAt,first.verifiedAt);
  }
  s.advance(100);s.mode("revised");
  const result=await s.cache.get({refresh:true});assert.equal(result.status,"fresh");
  assert.equal(result.data.rows.at(-1).ratePct,2.6);
});
test("CPI cache fails closed without verified evidence and on a backwards clock",async()=>{
  const s=setup();s.mode("fail");
  const first=await s.cache.get();assert.equal(first.status,"unavailable");assert.equal(first.data,null);
  s.advance(100);s.mode("ok");await s.cache.get();s.advance(-1);
  assert.equal(s.cache.peek().status,"unavailable");
  assert.equal(s.cache.peek().verifiedAt,null);
  assert.throws(()=>createCsuAnnualCpiCache({ttlMs:0}));
});
