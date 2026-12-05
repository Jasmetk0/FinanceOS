// Synthetic selector fixture and offline replay of strict metric selections.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {sample,FAMILIES} from "./build-ai-knowledge-pilot.mjs";
import {METRIC_SELECTION_MARKER,renderMetricSelection} from "../lib/shared/ai-metric-selection.ts";
const splits={train:[0,1,2,3,4,5,6,7],validation:[8,9],evaluation:[14,15,16,17]};
const instruction='Vyber pouze potřebné ukazatele pro otázku. Vrať JSON s přesně dvěma klíči: "summary":"metric-selection-v1" a "evidenceIds":[ID ukazatelů]. Neodpovídej větou, neuváděj hodnoty. Vyber i nedoložené ukazatele, pokud jsou nutné k odpovědi.';

function cases(split){
 return splits[split].flatMap(index=>FAMILIES.map(family=>sample(family,index,split)));
}
export function fixture(){
 return Object.fromEntries(Object.keys(splits).map(split=>[split,cases(split).map(s=>{
   // Values intentionally omitted from the model input. Source status remains
   // available for selecting necessary fields, not for generating amounts.
   const catalog=s.facts.map(({id,label,unit,availability,findingStatus,origin})=>({id,label,unit,availability,findingStatus,origin}));
   const expected={summary:METRIC_SELECTION_MARKER,evidenceIds:s.requiredMetricIds};
   const row={messages:[{role:"user",content:instruction+"\nUkazatele:\n"+JSON.stringify(catalog)+"\nOtázka: "+s.question},
     {role:"assistant",content:JSON.stringify(expected)}]};
   return {row,meta:{family:s.family,allowedIds:catalog.map(f=>f.id),expectedNumbers:[],missingValue:s.missingValue}};
 })]));
}
export function renderReplay(raw){
 if(!Array.isArray(raw)||raw.length!==32)throw Error("Expected fixed paired selector results");
 const evaluation=cases("evaluation");
 return raw.map((entry,i)=>{
   const s=evaluation[Math.floor(i/2)],mode=i%2?"adapter":"base",id="transfer-"+(Math.floor(i/2)+1);
   if(!entry||Object.keys(entry).length!==3||entry.id!==id||entry.mode!==mode||!("selection" in entry))throw Error("Invalid replay order");
   let rendered;
   try{rendered=renderMetricSelection(entry.selection,s.evidence,s.facts.map(f=>f.id));}catch{return {id,mode,accepted:false,exactSelection:false,rendered:null};}
   const exactSelection=rendered.facts.length===s.requiredMetricIds.length&&rendered.facts.every(f=>s.requiredMetricIds.includes(f.id));
   return {id,mode,accepted:true,exactSelection,rendered};
 });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="fixture")process.stdout.write(JSON.stringify(fixture()));
 else if(process.argv[2]==="render"){
   const input=readFileSync(0);
   if(input.length>256*1024)throw Error("Replay too large");
   process.stdout.write(JSON.stringify(renderReplay(JSON.parse(input.toString("utf8")))));
 }else throw Error("Invalid command");
}
