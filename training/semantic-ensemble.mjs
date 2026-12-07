// Rank fusion across heterogeneous classifiers. Never average raw neural
// softmax scores with naive Bayes log likelihoods. Candidate-only research.
const lexical=(a,b)=>a<b?-1:a>b?1:0;
export function fuseSemanticRanks(predictions,classes){
 if(!Array.isArray(predictions)||!predictions.length||!Array.isArray(classes)||!classes.includes("abstain")||new Set(classes).size!==classes.length)throw Error("Invalid ensemble inventory");
 const scores=new Map(classes.map(c=>[c,0])),votes=new Map(classes.map(c=>[c,0]));
 let knownMembers=0;
 for(const p of predictions){
   if(!p||!scores.has(p.candidate)||!Array.isArray(p.ranking)||!Number.isInteger(p.knownFeatures)||p.knownFeatures<0)throw Error("Invalid member prediction");
   votes.set(p.candidate,votes.get(p.candidate)+1);
   if(p.knownFeatures===0){
     if(p.candidate!=="abstain"||p.ranking.length!==0)throw Error("Invalid empty member prediction");
     scores.set("abstain",scores.get("abstain")+1);
     continue;
   }
   if(p.ranking.length!==classes.length||new Set(p.ranking).size!==classes.length||p.ranking.some(c=>!scores.has(c))||p.ranking[0]!==p.candidate)throw Error("Invalid member ranking");
   knownMembers++;
   // Normalized reciprocal rank (k=5); each member has equal weight.
   for(const [i,c] of p.ranking.entries())scores.set(c,scores.get(c)+6/(6+i));
 }
 const ranked=classes.map(classId=>({classId,score:scores.get(classId)/predictions.length,votes:votes.get(classId)}))
   .sort((a,b)=>b.score-a.score||b.votes-a.votes||lexical(a.classId,b.classId));
 return {candidate:knownMembers?ranked[0].classId:"abstain",ranking:knownMembers?ranked.map(x=>x.classId):[],
   margin:knownMembers?ranked[0].score-ranked[1].score:null,topVotes:knownMembers?ranked[0].votes:predictions.length,
   members:predictions.length,knownMembers};
}
export function selectEnsembleCandidate(fusion,policy){
 if(!fusion.knownMembers||fusion.candidate==="abstain")return {candidate:"abstain",reason:"ensemble-abstention"};
 if(!Number.isFinite(fusion.margin)||fusion.margin<=0||fusion.margin<policy.minMargin)return {candidate:"abstain",reason:"rank-separation"};
 if(fusion.topVotes<Math.ceil(fusion.members*policy.voteFraction))return {candidate:"abstain",reason:"member-disagreement"};
 return {candidate:fusion.candidate,reason:"candidate-only"};
}
export function ensemblePolicies(){
 return [{id:"rank",minMargin:0,voteFraction:0},{id:"margin",minMargin:.03,voteFraction:0},
  {id:"half-votes",minMargin:0,voteFraction:.5},{id:"unanimous",minMargin:0,voteFraction:1}];
}
export function evaluateEnsemblePolicy(rows,policy){
 if(rows.some(r=>r.split!=="validation"))throw Error("Development validation only");
 const observations=rows.map(r=>({id:r.id,expected:r.expected,...selectEnsembleCandidate(r.fusion,policy),top3:r.fusion.ranking.slice(0,3)}));
 const accepted=observations.filter(o=>o.candidate!=="abstain"),correctAccepted=accepted.filter(o=>o.candidate===o.expected).length;
 const negatives=observations.filter(o=>o.expected==="abstain"),unsupportedAccepted=accepted.filter(o=>o.expected==="abstain").length;
 const correct=correctAccepted+negatives.length-unsupportedAccepted;
 return {total:rows.length,correct,top3Correct:observations.filter(o=>o.top3.includes(o.expected)).length,
   accepted:accepted.length,correctAccepted,wrongAccepted:accepted.length-correctAccepted,unsupportedAccepted,
   rejectedSupported:observations.filter(o=>o.expected!=="abstain"&&o.candidate==="abstain").length,
   acceptedPrecision:accepted.length?correctAccepted/accepted.length:null,coverage:rows.length?accepted.length/rows.length:null,
   observations};
}
