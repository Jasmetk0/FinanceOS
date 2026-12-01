import test from "node:test";
import assert from "node:assert/strict";
import {parseProcessMemory,summarizeMemorySamples,readProcessMemory} from "../scripts/benchmark-memory.mjs";

test("Linux status memory uses exact keys and binary kB units",()=>{
 assert.deepEqual(parseProcessMemory("Name:\tnode\nVmSize: 9999 kB\nVmHWM:\t2048 kB\nVmRSS:\t1024 kB\n"),{rssBytes:1048576,highWaterBytes:2097152});
 for(const input of ["","VmRSS: 0 kB\nVmHWM: 10 kB","VmRSS: 20 kB\nVmHWM: 10 kB","VmRSS: 10 MB\nVmHWM: 20 kB","VmRSS: 10 kB\nVmHWM: 999999999999999999 kB","VmRSS: 10 kB"])assert.equal(parseProcessMemory(input),null);
});
test("memory summaries preserve missing observations and distinguish sampled RSS from lifetime high water",()=>{
 const r=summarizeMemorySamples([{rssBytes:10,highWaterBytes:20},null,{rssBytes:16,highWaterBytes:50},{rssBytes:12,highWaterBytes:60}]);
 assert.equal(r.expected,4);assert.equal(r.observed,3);assert.equal(r.rss.median,12);assert.equal(r.rss.max,16);assert.equal(r.lifetimeHighWaterBytes,60);
 assert.deepEqual(summarizeMemorySamples([null,null]),{expected:2,observed:0,rss:null,lifetimeHighWaterBytes:null});
});
test("process reader reports live Linux memory or explicitly unavailable",async()=>{
 const result=await readProcessMemory(process.pid);
 if(process.platform==="linux"){assert.ok(result.rssBytes>0);assert.ok(result.highWaterBytes>=result.rssBytes);}
 else assert.equal(result,null);
 assert.equal(await readProcessMemory(-1),null);
});
