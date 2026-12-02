import test from "node:test";
import assert from "node:assert/strict";
import { collectTrading212History } from "../lib/shared/trading212-history-pagination.ts";

const item = id => ({id});
const page = (ids, nextPagePath) => ({items:ids.map(item),nextPagePath});
function fixture(pages, overrides={}) {
  const calls=[];
  const opts={initialPath:"head",historicalCursor:null,recentCursor:null,
    fullScan:true,budget:8,key:r=>r.id,known:()=>false,
    validatePath:p=>{if(!Object.hasOwn(pages,p))throw Error("invalid path");},
    read:async p=>{calls.push(p);return pages[p];},...overrides};
  return {calls,run:()=>collectTrading212History(opts)};
}

test("initial audit visits eight pages and keeps the next historical cursor",async()=>{
  const pages=Object.fromEntries(Array.from({length:10},(_,i)=>[i===0?"head":"p"+i,page([i],i===9?null:"p"+(i+1))]));
  const {run,calls}=fixture(pages);
  const r=await run();
  assert.equal(calls.length,8);assert.equal(r.nextHistorical,"p8");
  assert.equal(r.nextRecent,undefined);
});

test("resumed audit imports recent transactions and continues deep history within same budget",async()=>{
  const pages={head:page(["new"],"recent"),recent:page(["known"],"older"),older:page(["old"],null),
    ...Object.fromEntries(Array.from({length:7},(_,i)=>["old"+i,page(["o"+i],i===6?null:"old"+(i+1))]))};
  const {run,calls}=fixture(pages,{historicalCursor:"old0",known:r=>r.id==="known"});
  const r=await run();
  assert.deepEqual(calls,["head","recent","old0","old1","old2","old3","old4","old5"]);
  assert.equal(r.nextHistorical,"old6");assert.equal(r.nextRecent,null);
  assert.ok(r.items.some(r=>r.id==="new"));
});

test("recent overflow resumes independently without stopping at a known intervening page",async()=>{
  const pages={head:page(["new1"],"r1"),r1:page(["new2"],"r2"),r2:page(["known"],"r3"),r3:page(["missing"],null),old:page(["old"],null)};
  const first=await fixture(pages,{historicalCursor:"old",known:r=>r.id==="known"}).run();
  assert.equal(first.nextRecent,"r2");assert.equal(first.nextHistorical,null);
  const second=await fixture(pages,{fullScan:false,recentCursor:first.nextRecent,known:r=>r.id==="known"}).run();
  assert.equal(second.nextRecent,null);assert.ok(second.items.some(r=>r.id==="missing"));
});

test("incremental traversal is bounded too and overlapping rows are not duplicated",async()=>{
  const pages={head:page(["new","same"],"next"),next:page(["same"],"old"),old:page(["same","old"],null)};
  const r=await fixture(pages,{historicalCursor:"old"}).run();
  assert.deepEqual(r.items.map(r=>r.id),["new","same","old"]);
  const long=Object.fromEntries(Array.from({length:10},(_,i)=>[i===0?"head":"p"+i,page([i],i===9?null:"p"+(i+1))]));
  const recent=await fixture(long,{fullScan:false}).run();
  assert.equal(recent.requests,8);assert.equal(recent.nextRecent,"p8");
});

test("explicit null alone marks terminal page; malformed response/cursor fails closed",async()=>{
  for(const payload of [{items:[]},{items:[item("a")],nextPagePath:""},{items:[null],nextPagePath:null},
    {items:[item("a")],nextPagePath:42},{items:[],nextPagePath:"next"},
    page(["a"],"head"),page(["a"],"untrusted")]){
    await assert.rejects(fixture({head:payload,next:page([],null)}).run());
  }
  const r=await fixture({head:page([],null)}).run();
  assert.equal(r.nextHistorical,null);assert.deepEqual(r.items,[]);
});

test("a network error rejects the entire collection without providing a checkpoint",async()=>{
  const pages={head:page(["new"],"next"),next:page(["old"],null)};
  await assert.rejects(fixture(pages,{read:async p=>{if(p==="next")throw Error("429");return pages[p];}}).run(),/429/);
});

test("periodic full audit walks past entirely known pages and finds older missing rows",async()=>{
  const pages={head:page(["known"],"middle"),middle:page(["also-known"],"tail"),tail:page(["missing"],null)};
  const {run,calls}=fixture(pages,{known:r=>r.id!=="missing"});
  const result=await run();
  assert.deepEqual(calls,["head","middle","tail"]);
  assert.equal(result.nextHistorical,null);
  assert.ok(result.items.some(row=>row.id==="missing"));
});
