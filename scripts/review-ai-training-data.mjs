import {openSync,fstatSync,readSync,closeSync} from "node:fs";
import {trainingQuality,trainingReviewTemplate,summarizeTrainingReview,reviewedTrainingExport,reviewedTrainingSnapshot} from "../lib/server/ai-training-quality.ts";
function readReview(path){
 const fd=openSync(path,"r");
 try{
   const stat=fstatSync(fd);
   if(!stat.isFile()||stat.size<1||stat.size>256*1024)throw Error("Invalid review file");
   const bytes=Buffer.alloc(stat.size+1);
   let count=0;
   while(count<bytes.length){
     const n=readSync(fd,bytes,count,bytes.length-count,null);
     if(!n)break;
     count+=n;
   }
   if(count!==stat.size)throw Error("Review file changed");
   return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,count)));
 }finally{closeSync(fd);}
}
const [action,...args]=process.argv.slice(2);
const emit=v=>process.stdout.write(JSON.stringify(v,null,2)+"\n");
try{
 if(action==="quality"&&args.length===0)emit(trainingQuality());
 else if(action==="template"&&args.length===0)emit(trainingReviewTemplate());
 else if(action==="check"&&args.length===1)emit(summarizeTrainingReview(readReview(args[0])));
 else if(action==="snapshot"&&args.length===2&&args[1]==="--review-confirmed")emit(reviewedTrainingSnapshot(readReview(args[0])));
 else if(action==="export"&&args.length===3&&["train","validation"].includes(args[0])&&args[2]==="--review-confirmed")process.stdout.write(reviewedTrainingExport(readReview(args[1]),args[0]));
 else{
   console.error("Usage: node scripts/review-ai-training-data.mjs quality|template|check <review.json>|export train|validation <review.json> --review-confirmed|snapshot <review.json> --review-confirmed");
   process.exitCode=2;
 }
}catch{console.error("Training quality/review validation failed.");process.exitCode=1;}
