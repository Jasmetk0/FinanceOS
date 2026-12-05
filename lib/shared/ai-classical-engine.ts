import {intentCatalog,planIntentDecision,INTENT_MARKER,type RoutingDecision} from "./ai-intent-plan.ts";
import {validLocalQuestion} from "./local-analysis.ts";

const METHODS=["centroid","naive-bayes"] as const;
type Method=typeof METHODS[number];
const GATES=["supported","clarify","unsupported"] as const;
const LABELS=[...intentCatalog().map(q=>q.id),"clarify","unsupported"];
const MAX_BYTES=2*1024*1024;
type Weights={label:string;bias:number;weights:Map<number,number>};
type Model={method:Method;vocabulary:Map<string,number>;idf:number[];classes:Weights[]};
type Prediction={decision:string;runnerUp:string;margin:number;knownFeatures:number;tieOrUnknown:boolean};
function record(value:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==keys.length||
    !keys.every(k=>Object.hasOwn(value,k)))throw Error("Invalid classical engine object");
 return value as Record<string,unknown>;
}
function finite(value:unknown,min:number,max:number):number{
 if(typeof value!=="number"||!Number.isFinite(value)||value<min||value>max)throw Error("Invalid classical weight");
 return value;
}
function parseModel(raw:unknown,method:Method,labels:readonly string[]):Model{
 const r=record(raw,["method","vocabulary","idf","classes"]);
 if(r.method!==method||!Array.isArray(r.vocabulary)||r.vocabulary.length<1||r.vocabulary.length>10000||
    !Array.isArray(r.idf)||r.idf.length!==(method==="centroid"?r.vocabulary.length:0)||
    !Array.isArray(r.classes)||r.classes.length!==labels.length)throw Error("Invalid model shape");
 const vocabulary=new Map<string,number>();
 for(const [i,k] of r.vocabulary.entries()){
   if(typeof k!=="string"||k.length>310||! /^(?:w:[a-z0-9]+|b:[a-z0-9]+ [a-z0-9]+|c:[a-z0-9^$]{3,4})$/.test(k)||
      vocabulary.has(k)||(i>0&&r.vocabulary[i-1]>=k))throw Error("Invalid vocabulary");
   vocabulary.set(k,i);
 }
 const idf=r.idf.map(v=>finite(v,1,20));
 const classes=r.classes.map((value,i)=>{
   const c=record(value,["label","bias","weights"]);
   if(c.label!==labels[i]||!Array.isArray(c.weights)||!c.weights.length||c.weights.length>vocabulary.size)throw Error("Invalid class");
   const bias=finite(c.bias,method==="centroid"?0:-30,0);
   if(method==="naive-bayes"&&bias>=0)throw Error("Invalid Bayes bias");
   const weights=new Map<number,number>();
   let prev=-1;
   for(const pair of c.weights){
     if(!Array.isArray(pair)||pair.length!==2||!Number.isInteger(pair[0])||pair[0]<=prev||pair[0]>=vocabulary.size)throw Error("Invalid sparse index");
     prev=pair[0];
     weights.set(prev,finite(pair[1],Number.MIN_VALUE,method==="centroid"?1:20));
   }
   if(method==="centroid"&&Math.abs([...weights.values()].reduce((s,w)=>s+w*w,0)-1)>1e-8)throw Error("Invalid centroid norm");
   if(method==="naive-bayes"){
     const reconstructed=Math.log(vocabulary.size+[...weights.values()].reduce((s,w)=>s+Math.expm1(w),0));
     if(Math.abs(reconstructed+bias)>1e-8)throw Error("Invalid Bayes denominator");
   }
   return {label:labels[i],bias,weights};
 });
 return {method,vocabulary,idf,classes};
}
export function classicalFeatures(question:string){
 // Czech/ASCII normalization, matches the reference fixture; Unicode outside
 // this domain may normalize differently in Python and JS.
 const words=question.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[^a-z0-9]+/g," ").trim().split(" ").filter(Boolean);
 const result=new Map<string,number>();
 const add=(k:string)=>result.set(k,(result.get(k)??0)+1);
 for(const w of words)add("w:"+w);
 for(let i=1;i<words.length;i++)add("b:"+words[i-1]+" "+words[i]);
 for(const w of words){
   const padded="^"+w+"$";
   for(const n of [3,4])for(let i=0;i+n<=padded.length;i++)add("c:"+padded.slice(i,i+n));
 }
 return result;
}
function classify(model:Model,features:Map<string,number>):Prediction{
 const known:Array<[number,number]>=[];
 for(const [k,n] of features){
   const i=model.vocabulary.get(k);
   if(i!==undefined)known.push([i,n]);
 }
 let scores:{label:string;score:number}[];
 if(model.method==="centroid"){
   const vector=known.map(([i,n])=>[i,(1+Math.log(n))*model.idf[i]] as const);
   const norm=Math.sqrt(vector.reduce((s,[,v])=>s+v*v,0));
   scores=model.classes.map(c=>({label:c.label,score:norm?vector.reduce((s,[i,v])=>s+v/norm*(c.weights.get(i)??0),0):0}));
 }else{
   const count=known.reduce((s,[,n])=>s+n,0);
   scores=model.classes.map(c=>({label:c.label,score:count?known.reduce((s,[i,n])=>s+n*((c.weights.get(i)??0)+c.bias),0)/count:0}));
 }
 scores.sort((a,b)=>b.score-a.score||(a.label<b.label?-1:a.label>b.label?1:0));
 const margin=scores[0].score-scores[1].score;
 const tieOrUnknown=!known.length||margin<=1e-12;
 const decision=tieOrUnknown?"clarify":scores[0].label;
 const runnerUp=scores.find(s=>s.label!==decision)!.label;
 return {decision,runnerUp,margin,knownFeatures:known.length,tieOrUnknown};
}
export function loadClassicalEngine(json:string){
 if(typeof json!=="string"||new TextEncoder().encode(json).length>MAX_BYTES)throw Error("Classical engine too large");
 const root=record(JSON.parse(json),["schema","training","models","executionAuthorized","deployable","syntheticOnly"]);
 if(root.schema!=="financeos-classical-engine-v1"||root.executionAuthorized!==false||root.deployable!==false||root.syntheticOnly!==true)throw Error("Invalid classical engine contract");
 const train=record(root.training,["routerCount","gateCount","routerSha256","gateExtraSha256"]);
 if(train.routerCount!==120||train.gateCount!==168||![train.routerSha256,train.gateExtraSha256].every(v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v)))throw Error("Invalid training metadata");
 const models=record(root.models,METHODS);
 const engines=METHODS.map(method=>{
   const arm=record(models[method],["router","gate"]);
   return {method,router:parseModel(arm.router,method,LABELS),gate:parseModel(arm.gate,method,GATES)};
 });
 // Retain validated maps inside closure. No file reads, model calls, database,
 // external requests or execution permissions in this runtime.
 return {predict(question:unknown,method:Method){
   if(!validLocalQuestion(question))throw Error("Invalid local question");
   const engine=engines.find(e=>e.method===method);
   if(!engine)throw Error("Invalid classifier method");
   const features=classicalFeatures(question);
   const router=classify(engine.router,features),gate=classify(engine.gate,features);
   const abstain=router.decision==="clarify"||router.decision==="unsupported";
   const decision=(abstain?router.decision:gate.decision==="supported"?router.decision:gate.decision) as RoutingDecision;
   const reason=abstain?"router-abstention":gate.decision==="supported"?"scope-proposal":"gate-veto";
   return {router,gate,decision,reason,plan:planIntentDecision({summary:INTENT_MARKER,evidenceIds:[decision]})};
 }};
}
