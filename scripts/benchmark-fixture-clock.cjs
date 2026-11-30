// Benchmark-only preload. Never import from application code.
// Freeze calendar Date construction for identical synthetic terminal valuations.
// Date.now(), performance.now() and timers remain real for runtime measurements.
"use strict";
const NativeDate=globalThis.Date;
const iso=process.env.FINANCEOS_BENCHMARK_CALENDAR_ISO;
if(!iso||!/^\d{4}-\d{2}-\d{2}T12:00:00\.000Z$/.test(iso))throw Error("Missing benchmark calendar");
const time=NativeDate.parse(iso);
if(!Number.isFinite(time)||new NativeDate(time).toISOString()!==iso)throw Error("Invalid benchmark calendar");
globalThis.Date=new Proxy(NativeDate,{
 construct(target,args,newTarget){
   return Reflect.construct(target,args.length?args:[time],newTarget);
 },
 apply(){return new NativeDate(time).toString();}
});
