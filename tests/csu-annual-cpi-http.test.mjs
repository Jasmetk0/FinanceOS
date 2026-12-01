import test from "node:test";
import assert from "node:assert/strict";
import {serveCsuAnnualCpi} from "../lib/server/csu-annual-cpi-http.mjs";
const url="http://127.0.0.1:3000/api/reference/czech-annual-cpi";
const empty={status:"unavailable",data:null,verifiedAt:null,lastAttempt:null};
function fixture(){
  let reads=0,refreshes=0;
  const cache={
    peek(){reads++;return empty;},
    async get(options){assert.deepEqual(options,{refresh:true});refreshes++;return empty;}
  };
  return {cache,counts:()=>[reads,refreshes]};
}
test("CPI HTTP GET is passive; explicit POST requests refresh",async()=>{
  const s=fixture();
  const read=await serveCsuAnnualCpi(new Request(url),s.cache);
  assert.equal(read.status,200);assert.deepEqual(await read.json(),empty);
  assert.equal(read.headers.get("cache-control"),"private, no-store");
  assert.equal(read.headers.get("x-content-type-options"),"nosniff");
  assert.deepEqual(s.counts(),[1,0]);
  const refresh=await serveCsuAnnualCpi(new Request(url,{method:"POST"}),s.cache);
  assert.equal(refresh.status,200);assert.deepEqual(s.counts(),[1,1]);
});
test("CPI HTTP rejects query parameters, bodies and Preview refresh before cache access",async()=>{
  const s=fixture();
  for(const [request,options,status] of [
    [new Request(url+"?year=2025"),{},400],
    [new Request(url+"?refresh=1",{method:"POST"}),{},400],
    [new Request(url,{method:"POST",body:"personal information"}),{},400],
    [new Request(url,{method:"PUT"}),{},405],
    [new Request(url,{method:"POST"}),{preview:true},403]
  ]){
    const response=await serveCsuAnnualCpi(request,s.cache,options);
    assert.equal(response.status,status);
    assert.equal(response.headers.get("cache-control"),"private, no-store");
    assert.ok(!(await response.text()).includes("personal information"));
  }
  assert.deepEqual(s.counts(),[0,0]);
  assert.equal((await serveCsuAnnualCpi(new Request(url),s.cache,{preview:true})).status,200);
  assert.deepEqual(s.counts(),[1,0]);
});
test("CPI HTTP does not disclose thrown transport or cache errors",async()=>{
  const broken={peek(){throw Error("SECRET");},async get(){throw Error("SECRET");}};
  for(const method of ["GET","POST"]){
    const response=await serveCsuAnnualCpi(new Request(url,{method}),broken);
    assert.equal(response.status,500);
    assert.ok(!(await response.text()).includes("SECRET"));
  }
});
