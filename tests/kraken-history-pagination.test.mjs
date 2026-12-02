import test from "node:test";
import assert from "node:assert/strict";
import {collectKrakenHistory} from "../lib/shared/kraken-history-pagination.ts";
const collect=(pages,known=()=>false,stopAtKnownPage=false)=>collectKrakenHistory({field:"trades",stopAtKnownPage,known,read:async offset=>{assert.ok(Object.hasOwn(pages,offset));return pages[offset];}});
test("full scan walks known pages and verifies exact distinct provider count",async()=>{
 const pages={0:{count:3,trades:{a:{},b:{}}},2:{count:3,trades:{c:{}}}};
 const result=await collect(pages,()=>true);
 assert.equal(result.complete,true);assert.equal(result.entries.length,3);assert.equal(result.pagesScanned,2);
 const incremental=await collect(pages,()=>true,true);assert.equal(incremental.complete,false);assert.equal(incremental.entries.length,0);
 assert.equal((await collect({0:{count:0,trades:{}}})).complete,true);
});
test("reject malformed counts, early empty pages, overlapping IDs, changing counts and overflow",async()=>{
 for(const pages of [
 {0:{trades:{}}},{0:{count:"0",trades:{}}},{0:{count:1,trades:[]}},
 {0:{count:2,trades:{a:{}}},1:{count:2,trades:{}}},
 {0:{count:2,trades:{a:{}}},1:{count:2,trades:{a:{}}}},
 {0:{count:2,trades:{a:{}}},1:{count:3,trades:{b:{}}}},
 {0:{count:0,trades:{a:{}}}},{0:{count:1,trades:{a:null}}}
 ])await assert.rejects(collect(pages));
});
