import test from "node:test";
import assert from "node:assert/strict";
import {createIssuerRefreshGate,createIssuerWriteQueue} from "../lib/xray/issuer-refresh-gate.ts";
test("manual refresh supersedes a pending automatic result and ignores late completion",()=>{
 const gate=createIssuerRefreshGate();
 const auto=gate.begin();
 const manual=gate.begin();
 assert.equal(auto.signal.aborted,true);
 assert.equal(auto.isCurrent(),false);
 assert.equal(manual.isCurrent(),true);
 gate.cancel();
 assert.equal(manual.signal.aborted,true);
 assert.equal(manual.isCurrent(),false);
});
test("parent cancellation invalidates current request without affecting next generation",()=>{
 const gate=createIssuerRefreshGate(),parent=new AbortController();
 const first=gate.begin(parent.signal);
 parent.abort();
 assert.equal(first.isCurrent(),false);
 assert.equal(gate.begin().isCurrent(),true);
});
test("cache writes finish in order, skip superseded pending writes and recover from failure",async()=>{
 const gate=createIssuerRefreshGate(),writes=createIssuerWriteQueue(),order=[];
 let release;
 const blocking=new Promise(resolve=>{release=resolve;});
 const first=gate.begin();
 const a=writes.enqueue(async()=>{order.push("start1");await blocking;order.push("finish1");},first.isCurrent);
 await Promise.resolve();
 const second=gate.begin();
 const b=writes.enqueue(async()=>{order.push("stale2");},second.isCurrent);
 const third=gate.begin();
 const c=writes.enqueue(async()=>{order.push("write3");throw Error("synthetic disk failure");},third.isCurrent);
 const rejection=assert.rejects(c,/synthetic disk failure/);
 release();
 await Promise.all([a,b,rejection]);
 const fourth=gate.begin();
 await writes.enqueue(async()=>{order.push("write4");},fourth.isCurrent);
 assert.deepEqual(order,["start1","finish1","write3","write4"]);
});
