import {buildTrainingDataset} from "../lib/server/ai-training-data.ts";
const [split,confirm,...rest]=process.argv.slice(2);
if(!["train","validation","manifest"].includes(split)||confirm!=="--synthetic-only"||rest.length){
 console.error("Usage: node scripts/export-ai-training-data.mjs train|validation|manifest --synthetic-only");
 process.exitCode=2;
}else{
 try{
   const data=buildTrainingDataset();
   process.stdout.write(split==="manifest"?JSON.stringify(data.manifest,null,2)+"\n":data[split]);
 }catch{console.error("Synthetic training data validation failed.");process.exitCode=1;}
}
