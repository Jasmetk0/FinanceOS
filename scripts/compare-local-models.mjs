import fs from "node:fs";
import {createReviewTemplate,summarizeEvaluation} from "../lib/server/ai-evaluation-review.ts";
function read(file){
 const stat=fs.statSync(file);if(!stat.isFile()||stat.size>2*1024*1024)throw Error("Invalid report file");
 const raw=fs.readFileSync(file,"utf8");if(Buffer.byteLength(raw)>2*1024*1024)throw Error("Report too large");
 return JSON.parse(raw);
}
try{
 const [mode,...args]=process.argv.slice(2);
 if(mode==="template"&&args.length===1)console.log(JSON.stringify(createReviewTemplate(read(args[0])),null,2));
 else if(mode==="compare"&&args.length>=1&&args.length<=20){
   const results=args.map(file=>{const report=read(file);return summarizeEvaluation(report);});
   console.log(JSON.stringify({comparison:"technical-only",results},null,2));
 }else if(mode==="reviewed"&&args.length>=2&&args.length<=40&&args.length%2===0){
   const results=[];for(let i=0;i<args.length;i+=2)results.push(summarizeEvaluation(read(args[i]),read(args[i+1])));
   console.log(JSON.stringify({comparison:"human-reviewed",results},null,2));
 }else throw Error("Usage");
}catch{
 console.error("Usage: node scripts/compare-local-models.mjs template <report.json> | compare <report.json>... | reviewed <report.json> <review.json> ...");
 console.error("All reports must use the exact current synthetic suite. Review files must match the report hash.");
 process.exitCode=2;
}
