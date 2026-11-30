import test from "node:test";
import assert from "node:assert/strict";
import {createSyncCoordinator,parseSyncRequest} from "../lib/shared/sync-coordinator.ts";
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("overlapping full syncs share one complete batch, including providers already finished",async()=>{
  const gates={a:deferred(),b:deferred(),c:deferred()};
  const calls=[];
  const sync=createSyncCoordinator(async p=>{calls.push(p);return gates[p].promise;},(p,e)=>({p,error:String(e)}));
  const first=sync.all(["a","b","c"]);
  assert.strictEqual(sync.all(["a","b","c"]),first);
  await tick();assert.deepEqual(calls,["a"]);
  gates.a.resolve("A");await tick();assert.deepEqual(calls,["a","b"]);
  assert.equal(await sync.one("a"),"A");
  const joined=sync.one("c");
  gates.b.resolve("B");await tick();assert.deepEqual(calls,["a","b","c"]);
  gates.c.resolve("C");
  assert.equal(await joined,"C");assert.deepEqual(await first,["A","B","C"]);
  assert.deepEqual(calls,["a","b","c"]);
});

test("manual request before all sync joins the existing provider; no concurrent provider work",async()=>{
  const gate=deferred();const calls=[];let active=0,peak=0;
  const sync=createSyncCoordinator(async p=>{calls.push(p);active++;peak=Math.max(peak,active);
    try{if(p==="b")await gate.promise;return p;}finally{active--;}},(p,e)=>String(e));
  const manual=sync.one("b");
  assert.strictEqual(sync.one("b"),manual);
  const all=sync.all(["a","b","a","c"]);
  await tick();assert.deepEqual(calls,["b"]);
  gate.resolve();assert.deepEqual(await all,["a","b","c"]);
  assert.equal(peak,1);assert.deepEqual(calls,["b","a","c"]);
});

test("failed provider does not prevent other providers, and a later batch really retries",async()=>{
  let failures=1;const calls=[];
  const sync=createSyncCoordinator(async p=>{calls.push(p);if(p==="a"&&failures-->0)throw Error("temporary");return {p,ok:true};},
    (p,e)=>({p,ok:false,error:String(e)}));
  const first=await sync.all(["a","b"]);
  assert.equal(first[0].ok,false);assert.equal(first[1].ok,true);
  assert.deepEqual(await sync.all(["a","b"]),[{p:"a",ok:true},{p:"b",ok:true}]);
  assert.deepEqual(calls,["a","b","a","b"]);
});

test("sequential manual requests for different providers are queued and next batch refreshes",async()=>{
  const gate=deferred(),calls=[];
  const sync=createSyncCoordinator(async p=>{calls.push(p);if(p==="a")await gate.promise;return p;},(p,e)=>String(e));
  const a=sync.one("a"),b=sync.one("b");await tick();assert.deepEqual(calls,["a"]);
  gate.resolve();assert.deepEqual(await Promise.all([a,b]),["a","b"]);
  assert.equal(await sync.one("b"),"b");assert.deepEqual(calls,["a","b","b"]);
});

test("empty batch resolves and a later nonempty batch is not cached",async()=>{
  const sync=createSyncCoordinator(async p=>p,(p,e)=>String(e));
  assert.deepEqual(await sync.all([]),[]);
  assert.deepEqual(await sync.all(["a"]),["a"]);
});

test("sync body validation accepts only supported provider IDs or explicit all",()=>{
  assert.deepEqual(parseSyncRequest(""),{provider:null});
  assert.deepEqual(parseSyncRequest("{}"),{provider:null});
  for(const provider of ["trading212","kraken","phantom"])
    assert.deepEqual(parseSyncRequest(JSON.stringify({provider})),{provider});
  for(const raw of ["null","[]","false","{","{\"provider\":null}","{\"provider\":\"\"}","{\"provider\":\"manual\"}","{\"provider\":123}"])
    assert.throws(()=>parseSyncRequest(raw));
});
