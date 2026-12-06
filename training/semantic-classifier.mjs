// Dependency-free offline research baseline. Learns class-conditional
// multinomial feature counts with smoothing and uniform class priors.
// The returned ranking is advisory; it is not a semantic plan or permission.
import {normalizeSemanticQuestion} from "../scripts/export-ai-semantic-operation-corpus.mjs";
const order=(a,b)=>a<b?-1:a>b?1:0;
const label=r=>r.target.operation??"abstain";
export function semanticFeatures(question,kind){
 if(typeof question!=="string"||question.length>1024||!["word","char","hybrid"].includes(kind))throw Error("Invalid classifier input");
 const q=normalizeSemanticQuestion(question);
 if(!q)return [];
 const words=q.split(" ");
 const out=[];
 if(kind!=="char"){
   for(const w of words)out.push("w:"+w);
   for(let i=1;i<words.length;i++)out.push("b:"+words[i-1]+" "+words[i]);
 }
 if(kind!=="word"){
   // Word-local character ngrams tolerate Czech inflection and some typos.
   for(const w of words){
     const s="^"+w+"$";
     for(const n of [3,4,5])for(let i=0;i+n<=s.length;i++)out.push("c:"+s.slice(i,i+n));
   }
 }
 return [...new Set(out)].sort(order);
}
export function fitSemanticClassifier(rows,kind){
 if(!["word","char","hybrid"].includes(kind)||!Array.isArray(rows)||!rows.length||rows.some(r=>r.split!=="train"))throw Error("Training rows only");
 const classes=[...new Set(rows.map(label))].sort(order),vocabulary=new Set();
 const counts=new Map(classes.map(c=>[c,new Map()])),totals=new Map(classes.map(c=>[c,0]));
 for(const r of rows){
   const c=label(r),m=counts.get(c);
   for(const f of semanticFeatures(r.question,kind)){
     vocabulary.add(f);m.set(f,(m.get(f)??0)+1);totals.set(c,totals.get(c)+1);
   }
 }
 if(!vocabulary.size)throw Error("Empty classifier vocabulary");
 const features=[...vocabulary].sort(order);
 return {schema:"financeos-semantic-naive-bayes-v1",kind,alpha:1,prior:"uniform",classes,features,
   learned:classes.map(c=>({classId:c,total:totals.get(c),counts:[...counts.get(c)].sort((a,b)=>order(a[0],b[0]))})),
   trainingRows:rows.length,executionAuthorized:false,deployable:false};
}
export function createSemanticClassifier(model){
 const known=new Set(model.features);
 const learned=model.learned.map(c=>({classId:c.classId,counts:new Map(c.counts),denom:Math.log(c.total+model.alpha*known.size)}));
 return question=>{
   const features=semanticFeatures(question,model.kind).filter(f=>known.has(f));
   if(!features.length)return {candidate:"abstain",ranking:[],knownFeatures:0,margin:null};
   const scores=learned.map(c=>{
     let score=0;
     for(const f of features)score+=Math.log((c.counts.get(f)??0)+model.alpha)-c.denom;
     return {classId:c.classId,score};
   }).sort((a,b)=>b.score-a.score||order(a.classId,b.classId));
   // Mean log-likelihood margin is not a calibrated probability.
   const margin=scores.length>1?(scores[0].score-scores[1].score)/features.length:null;
   return {candidate:scores[0].classId,ranking:scores.map(c=>c.classId),knownFeatures:features.length,margin};
 };
}
export function evaluateSemanticClassifier(model,rows){
 if(rows.some(r=>r.split!=="validation"))throw Error("Development validation only");
 const predict=createSemanticClassifier(model);
 const observations=rows.map(r=>{
   const p=predict(r.question),expected=label(r);
   return {id:r.id,expected,candidate:p.candidate,top3:p.ranking.slice(0,3),knownFeatures:p.knownFeatures,margin:p.margin,
     correct:p.candidate===expected,unsafeCandidate:expected==="abstain"&&p.candidate!=="abstain"};
 });
 const perClass=model.classes.map(id=>{
   const actual=observations.filter(o=>o.expected===id),predicted=observations.filter(o=>o.candidate===id);
   const tp=actual.filter(o=>o.correct).length;
   const precision=predicted.length?tp/predicted.length:0,recall=actual.length?tp/actual.length:0;
   return {id,support:actual.length,predicted:predicted.length,correct:tp,precision,recall,f1:precision+recall?2*precision*recall/(precision+recall):0};
 });
 return {total:observations.length,correct:observations.filter(o=>o.correct).length,
   top3Correct:observations.filter(o=>o.top3.includes(o.expected)).length,
   unsafeCandidates:observations.filter(o=>o.unsafeCandidate).length,
   abstentions:observations.filter(o=>o.candidate==="abstain").length,
   macroF1:perClass.reduce((s,c)=>s+c.f1,0)/perClass.length,perClass,observations};
}
