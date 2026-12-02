import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const preload=fileURLToPath(new URL("../scripts/benchmark-fixture-clock.cjs",import.meta.url));
const iso="2026-11-30T12:00:00.000Z";
function run(code,value=iso){
 return spawnSync(process.execPath,["--require",preload,"-e",code],{encoding:"utf8",env:{...process.env,FINANCEOS_BENCHMARK_CALENDAR_ISO:value}});
}
test("zero argument Date reads use fixed synthetic valuation time, explicit dates stay exact",()=>{
 const r=run(`const a=require("node:assert/strict");
 a.equal(new Date().toISOString(),"${iso}");
 a.equal(Date(),new Date("${iso}").toString());
 a.equal(new Date(0).toISOString(),"1970-01-01T00:00:00.000Z");
 a.ok(Number.isNaN(new Date(undefined).getTime()));
 a.equal(Date.parse("${iso}"),Date.UTC(2026,10,30,12));
 a.ok(new Date() instanceof Date);
 class Extended extends Date{};a.ok(new Extended() instanceof Extended);
 a.equal(new Extended().toISOString(),"${iso}");`);
 assert.equal(r.status,0,r.stderr);
});
test("Date.now and monotonic timers remain live",()=>{
 const r=run(`const a=require("node:assert/strict");const wall=Date.now(),mono=performance.now();
 setTimeout(()=>{a.ok(Date.now()>wall);a.ok(performance.now()>mono);a.equal(new Date().toISOString(),"${iso}");},30);`);
 assert.equal(r.status,0,r.stderr);
});
test("invalid or impossible fixture dates fail closed",()=>{
 for(const bad of ["","2026-02-31T12:00:00.000Z","2026-11-30T00:00:00.000Z"]){
   const r=run("throw Error('should not execute')",bad);
   assert.notEqual(r.status,0);assert.match(r.stderr,/benchmark calendar/);assert.doesNotMatch(r.stderr,/should not execute/);
 }
});
