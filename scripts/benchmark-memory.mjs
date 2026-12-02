import { readFile } from "node:fs/promises";
import { summarizeSamples } from "./benchmark-stats.mjs";

/** Linux kernel process RSS and lifetime high-water mark, not JS heap or tree RSS. */
export function parseProcessMemory(status){
 const bytes=key=>{
   const match=status.match(new RegExp("^"+key+":\\s+(\\d+)\\s+kB\\s*$","m"));
   if(!match)return null;
   const value=Number(match[1])*1024;
   return Number.isSafeInteger(value)&&value>0?value:null;
 };
 const rssBytes=bytes("VmRSS"),highWaterBytes=bytes("VmHWM");
 if(rssBytes===null||highWaterBytes===null||highWaterBytes<rssBytes)return null;
 return {rssBytes,highWaterBytes};
}
export async function readProcessMemory(pid){
 if(process.platform!=="linux"||!Number.isSafeInteger(pid)||pid<=0)return null;
 try{return parseProcessMemory(await readFile("/proc/"+pid+"/status","utf8"));}
 catch{return null;}
}
/** Missing observations are counted, never filled with zero. */
export function summarizeMemorySamples(samples){
 const available=samples.filter(value=>value!==null);
 return {expected:samples.length,observed:available.length,
   rss:available.length?summarizeSamples(available.map(x=>x.rssBytes)):null,
   lifetimeHighWaterBytes:available.length?Math.max(...available.map(x=>x.highWaterBytes)):null};
}
