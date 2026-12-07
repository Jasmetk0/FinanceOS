// Development-only lexical diagnostics. Never score or expose test rows.
// Frozen test identity is checked by the corpus builder, not by this audit.
import {createHash} from "node:crypto";
import {readFileSync,statSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {normalizeSemanticQuestion} from "./export-ai-semantic-operation-corpus.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const label=r=>r.target.operation??"abstain";
const lexical=(a,b)=>a<b?-1:a>b?1:0;
const tokens=q=>new Set(normalizeSemanticQuestion(q).split(" ").filter(Boolean));
const trigrams=q=>{
 const s=" "+normalizeSemanticQuestion(q)+" ";
 return new Set(Array.from({length:Math.max(0,s.length-2)},(_,i)=>s.slice(i,i+3)));
};
function jaccard(a,b){
 let intersection=0;
 for(const x of a)if(b.has(x))intersection++;
 const union=a.size+b.size-intersection;
 return union?Math.round(intersection*10000/union):0;
}
function features(r){return {id:r.id,label:label(r),tokens:tokens(r.question),trigrams:trigrams(r.question)};}
function pair(a,b){
 const token=jaccard(a.tokens,b.tokens),character=jaccard(a.trigrams,b.trigrams);
 return {left:a.id,right:b.id,leftLabel:a.label,rightLabel:b.label,tokenSimilarityBp:token,characterSimilarityBp:character,scoreBp:Math.max(token,character)};
}
const byScore=(a,b)=>b.scoreBp-a.scoreBp||lexical(a.left,b.left)||lexical(a.right,b.right);
const threshold=6000; // heuristic, fixed before running; no model threshold
export function lexicalSimilarity(a,b){return pair(features({id:"a",question:a,target:{}}),features({id:"b",question:b,target:{}}));}
function developmentRows(){
 return buildSemanticDiversityCorpus().filter(r=>r.split==="train"||r.split==="validation");
}
export function buildSemanticCorpusQuality(){
 const manifest=buildSemanticDiversityManifest(),rows=developmentRows();
 const train=rows.filter(r=>r.split==="train"),validation=rows.filter(r=>r.split==="validation");
 const tf=train.map(features),vf=validation.map(features);
 const sameLabel=[],crossLabel=[],crossSplit=[];
 const risk=new Map();
 for(let i=0;i<tf.length;i++)for(let j=i+1;j<tf.length;j++){
   const p=pair(tf[i],tf[j]);
   if(p.scoreBp<threshold)continue;
   if(p.leftLabel===p.rightLabel)sameLabel.push(p);
   else{
     crossLabel.push(p);
     const labels=[p.leftLabel,p.rightLabel].sort(lexical),key=labels.join("|");
     const item=risk.get(key)??{labels,count:0,maxScoreBp:0};
     item.count++;item.maxScoreBp=Math.max(item.maxScoreBp,p.scoreBp);risk.set(key,item);
   }
 }
 // Validation similarity is descriptive only. No test feature extraction,
 // pair ranking, per-test-row review, threshold fitting or automatic edits.
 for(const a of vf)for(const b of tf){
   const p=pair(a,b);
   if(p.scoreBp>=threshold)crossSplit.push(p);
 }
 const classes=[...new Set(train.map(label))].sort(lexical).map(id=>({
   id,train:train.filter(r=>label(r)===id).length,validation:validation.filter(r=>label(r)===id).length,
   trainFamilies:new Set(train.filter(r=>label(r)===id).map(r=>r.family)).size
 }));
 const lengths=rows.map(r=>r.question.length);
 return {schema:"financeos-semantic-corpus-quality-v1",datasetSha256:manifest.datasetSha256,
   developmentSha256:hash(rows),syntheticOnly:true,independentReview:false,trainingApproved:false,deployable:false,
   semanticConsistencyVerified:false,testAnalyzed:false,
   method:{token:"normalized unique word Jaccard",character:"normalized padded character trigram Jaccard",score:"maximum",thresholdBp:threshold,scale:10000,heuristic:true},
   inventory:{train:train.length,validation:validation.length,classes:classes.length,testRowsExcluded:manifest.splits.test.rows,
     minCharacters:Math.min(...lengths),maxCharacters:Math.max(...lengths),trainPairs:tf.length*(tf.length-1)/2,crossSplitPairs:tf.length*vf.length},
   classes,similarity:{sameLabelTrainCount:sameLabel.length,crossLabelTrainCount:crossLabel.length,crossSplitCount:crossSplit.length,
     sameLabelTrain:sameLabel.sort(byScore).slice(0,30),crossLabelTrain:crossLabel.sort(byScore).slice(0,50),
     crossSplit:crossSplit.sort(byScore).slice(0,30),
     classPairs:[...risk.values()].sort((a,b)=>b.count-a.count||b.maxScoreBp-a.maxScoreBp||lexical(a.labels.join("|"),b.labels.join("|")))}};
}
// Bind a human review worksheet to the exact development dataset.
// A reviewer must independently assess intent, not just lexical overlap.
export function buildSemanticCorpusReviewTemplate(){
 const rows=developmentRows();
 return {schema:"financeos-semantic-corpus-review-v1",developmentSha256:hash(rows),
   entries:rows.map(r=>({id:r.id,rowSha256:hash(r),status:"pending",note:""}))};
}
export function inspectSemanticCorpusReview(raw){
 const expected=buildSemanticCorpusReviewTemplate();
 if(!raw||raw.schema!==expected.schema||raw.developmentSha256!==expected.developmentSha256||
    !Array.isArray(raw.entries)||raw.entries.length!==expected.entries.length)throw Error("Review does not match development corpus");
 const counts={pass:0,fail:0,pending:0};
 for(const [i,e] of raw.entries.entries()){
   const x=expected.entries[i];
   if(!e||e.id!==x.id||e.rowSha256!==x.rowSha256||!Object.hasOwn(counts,e.status)||
      typeof e.note!=="string"||e.note.length>2000||(e.status==="fail"&&!e.note.trim()))throw Error("Invalid review entry "+x.id);
   counts[e.status]++;
 }
 return {schema:"financeos-semantic-corpus-review-check-v1",developmentSha256:expected.developmentSha256,
   counts,allMarkedPass:counts.pass===expected.entries.length,reviewerAuthenticated:false,independentReviewVerified:false,trainingApproved:false,deployable:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,flag,...rest]=process.argv.slice(2);
 if(flag!=="--synthetic-research-only"||
    (!["quality","template"].includes(mode)||rest.length!==0)&&!(mode==="check"&&rest.length===1)){
   console.error("Usage: node scripts/audit-ai-semantic-corpus.mjs quality|template --synthetic-research-only OR check --synthetic-research-only review.json");process.exitCode=2;
 }else if(mode==="check"){
   try{
     const stat=statSync(rest[0]);
     if(!stat.isFile()||stat.size>2_000_000)throw Error("Invalid review file");
     console.log(JSON.stringify(inspectSemanticCorpusReview(JSON.parse(readFileSync(rest[0],"utf8"))),null,2));
   }catch(error){console.error(String(error));process.exitCode=2;}
 }else console.log(JSON.stringify(mode==="quality"?buildSemanticCorpusQuality():buildSemanticCorpusReviewTemplate(),null,2));
}
