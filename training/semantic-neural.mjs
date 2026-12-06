// Small offline MLP trained from scratch. No external weights, network
// requests, financial reports, or authority. Sparse binary text features
// feed a dense tanh hidden layer and a softmax classification head.
import {semanticFeatures} from "./semantic-classifier.mjs";
const order=(a,b)=>a<b?-1:a>b?1:0;
const label=r=>r.target.operation??"abstain";
function random(seed){
 let state=seed>>>0;
 return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
}
function weights(n,scale,rng){return Float64Array.from({length:n},()=>scale*(2*rng()-1));}
function encode(question,kind,index){
 return semanticFeatures(question,kind).filter(f=>index.has(f)).map(f=>index.get(f));
}
function forward(m,active){
 const h=Float64Array.from(m.b1),scale=active.length?1/Math.sqrt(active.length):0;
 for(const i of active)for(let j=0;j<m.hidden;j++)h[j]+=m.w1[i*m.hidden+j]*scale;
 for(let j=0;j<h.length;j++)h[j]=Math.tanh(h[j]);
 const logits=Float64Array.from(m.b2);
 for(let c=0;c<m.classes.length;c++)for(let j=0;j<m.hidden;j++)logits[c]+=m.w2[j*m.classes.length+c]*h[j];
 const max=Math.max(...logits),prob=Float64Array.from(logits,x=>Math.exp(x-max));
 const sum=prob.reduce((a,b)=>a+b,0);
 for(let c=0;c<prob.length;c++)prob[c]/=sum;
 return {h,prob,scale};
}
function loss(m,examples){
 let total=0;
 for(const e of examples)total-=Math.log(Math.max(1e-300,forward(m,e.active).prob[e.target]));
 return total/examples.length;
}
/** Backpropagation uses output weights BEFORE their update when computing
 * hidden gradients. One sparse SGD step per example, class-balanced
 * weighting, fixed schedule, seeded shuffling; no validation feedback. */
function step(m,e,lr){
 const {h,prob,scale}=forward(m,e.active),n=m.classes.length;
 const delta=Float64Array.from(prob,(p,c)=>(p-(c===e.target?1:0))*e.weight);
 const dh=new Float64Array(m.hidden);
 for(let j=0;j<m.hidden;j++){
   let d=0;
   for(let c=0;c<n;c++)d+=m.w2[j*n+c]*delta[c];
   dh[j]=d*(1-h[j]*h[j]);
 }
 for(let j=0;j<m.hidden;j++){
   for(let c=0;c<n;c++)m.w2[j*n+c]-=lr*h[j]*delta[c];
   m.b1[j]-=lr*dh[j];
 }
 for(let c=0;c<n;c++)m.b2[c]-=lr*delta[c];
 for(const i of e.active)for(let j=0;j<m.hidden;j++)m.w1[i*m.hidden+j]-=lr*scale*dh[j];
}
export function fitSemanticNeural(rows,config){
 const {kind,hidden,epochs,learningRate,seed,featureDropout=0}=config;
 if(!Array.isArray(rows)||!rows.length||rows.some(r=>r.split!=="train")||
    !["word","char","hybrid"].includes(kind)||!Number.isInteger(hidden)||hidden<2||hidden>64||
    !Number.isInteger(epochs)||epochs<1||epochs>150||!Number.isFinite(learningRate)||learningRate<=0||learningRate>.3||
    !Number.isInteger(seed)||seed<0||seed>4294967295||!Number.isFinite(featureDropout)||featureDropout<0||featureDropout>.5)throw Error("Invalid neural training configuration or split");
 const classes=[...new Set(rows.map(label))].sort(order),classIndex=new Map(classes.map((c,i)=>[c,i]));
 const features=[...new Set(rows.flatMap(r=>semanticFeatures(r.question,kind)))].sort(order);
 if(classes.length<2||!features.length)throw Error("Empty neural vocabulary or insufficient classes");
 const index=new Map(features.map((f,i)=>[f,i])),rng=random(seed);
 const m={schema:"financeos-semantic-neural-v1",kind,hidden,classes,features,
   w1:weights(features.length*hidden,Math.sqrt(6/(features.length+hidden)),rng),b1:new Float64Array(hidden),
   w2:weights(hidden*classes.length,Math.sqrt(6/(hidden+classes.length)),rng),b2:new Float64Array(classes.length),
   executionAuthorized:false,deployable:false};
 const counts=classes.map(c=>rows.filter(r=>label(r)===c).length);
 const examples=rows.map(r=>{const target=classIndex.get(label(r));return {target,active:encode(r.question,kind,index),weight:rows.length/(classes.length*counts[target])};});
 const initialLoss=loss(m,examples),history=[];
 const shuffled=examples.map((_,i)=>i);
 // Separate random stream keeps the initialization and shuffle sequence
 // identical to the no-dropout run for a given seed and architecture.
 const maskRandom=random((seed^0x9e3779b9)>>>0);
 for(let epoch=0;epoch<epochs;epoch++){
   for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
   const lr=learningRate/(1+epoch/epochs);
   for(const i of shuffled){
     const e=examples[i];
     if(featureDropout===0){step(m,e,lr);continue;}
     const active=e.active.filter(()=>maskRandom()>=featureDropout);
     // Keep one known feature when every feature was dropped. Forward
     // normalizes by sqrt(retained feature count); this is input masking,
     // not inverted hidden-layer dropout.
     if(!active.length&&e.active.length)active.push(e.active[Math.floor(maskRandom()*e.active.length)]);
     step(m,{...e,active},lr);
   }
   const current=loss(m,examples);
   if(!Number.isFinite(current))throw Error("Nonfinite neural loss");
   history.push({epoch:epoch+1,loss:current});
 }
 return {model:m,training:{initialLoss,finalLoss:history.at(-1).loss,history,rows:rows.length,
   parameterCount:m.w1.length+m.b1.length+m.w2.length+m.b2.length,
   classBalanced:true,validationUsedForTraining:false}};
}
export function createSemanticNeuralPredictor(m){
 const index=new Map(m.features.map((f,i)=>[f,i]));
 return question=>{
   const active=encode(question,m.kind,index);
   if(!active.length)return {candidate:"abstain",ranking:[],knownFeatures:0,margin:null};
   const {prob}=forward(m,active);
   const rank=m.classes.map((classId,i)=>({classId,score:prob[i]})).sort((a,b)=>b.score-a.score||order(a.classId,b.classId));
   return {candidate:rank[0].classId,ranking:rank.map(r=>r.classId),knownFeatures:active.length,margin:rank[0].score-rank[1].score};
 };
}
export function evaluateSemanticNeural(m,rows){
 if(rows.some(r=>r.split!=="validation"))throw Error("Development validation only");
 const predict=createSemanticNeuralPredictor(m);
 const observations=rows.map(r=>{
   const p=predict(r.question),expected=label(r);
   return {id:r.id,expected,candidate:p.candidate,top3:p.ranking.slice(0,3),knownFeatures:p.knownFeatures,margin:p.margin,
     correct:p.candidate===expected,unsafeCandidate:expected==="abstain"&&p.candidate!=="abstain"};
 });
 const perClass=m.classes.map(id=>{
   const actual=observations.filter(o=>o.expected===id),predicted=observations.filter(o=>o.candidate===id),tp=actual.filter(o=>o.correct).length;
   const precision=predicted.length?tp/predicted.length:0,recall=actual.length?tp/actual.length:0;
   return {id,support:actual.length,predicted:predicted.length,correct:tp,precision,recall,f1:precision+recall?2*precision*recall/(precision+recall):0};
 });
 return {total:observations.length,correct:observations.filter(o=>o.correct).length,top3Correct:observations.filter(o=>o.top3.includes(o.expected)).length,
   unsafeCandidates:observations.filter(o=>o.unsafeCandidate).length,abstentions:observations.filter(o=>o.candidate==="abstain").length,
   macroF1:perClass.reduce((s,c)=>s+c.f1,0)/perClass.length,perClass,observations};
}

/** Full, unmasked development diagnostics, computed only after fitting.
 * Cross-entropy includes all known-class rows, including unknown-feature
 * rows (bias-only logits); accuracy follows the public abstention rule. */
export function semanticNeuralDiagnostics(m,rows,split){
 if(!["train","validation"].includes(split)||!rows.length||rows.some(r=>r.split!==split))throw Error("Development diagnostics only");
 const index=new Map(m.features.map((f,i)=>[f,i])),classIndex=new Map(m.classes.map((c,i)=>[c,i]));
 const examples=rows.map(r=>{
   const target=classIndex.get(label(r));
   if(target===undefined)throw Error("Unknown diagnostic label");
   return {active:encode(r.question,m.kind,index),target};
 });
 const predict=createSemanticNeuralPredictor(m);
 const correct=rows.filter(r=>predict(r.question).candidate===label(r)).length;
 return {split,rows:rows.length,correct,accuracy:correct/rows.length,crossEntropy:loss(m,examples),
   unknownFeatureRows:examples.filter(e=>!e.active.length).length};
}
