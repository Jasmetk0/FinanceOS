// Research-only selective policies over the fixed phase 141 classifiers.
// A margin is a likelihood separation, NOT a calibrated probability.
// No policy can approve evidence, a semantic plan, or a financial action.
const kinds=["word","char","hybrid"];
const thresholds=[0,0.005,0.01,0.02,0.04,0.08,0.16,0.32];
export function semanticSelectivePolicies(){
 return [
  ...kinds.flatMap(kind=>thresholds.map(minMargin=>({id:kind+"-margin-"+minMargin,kind,agreement:[],minMargin,minFeatures:1}))),
  ...thresholds.map(minMargin=>({id:"hybrid-char-agreement-"+minMargin,kind:"hybrid",agreement:["char"],minMargin,minFeatures:1})),
  ...thresholds.map(minMargin=>({id:"all-agreement-"+minMargin,kind:"hybrid",agreement:["char","word"],minMargin,minFeatures:1}))
 ];
}
export function selectSemanticCandidate(predictions,policy){
 const p=predictions[policy.kind];
 if(!p||p.candidate==="abstain"||!p.knownFeatures)return {candidate:"abstain",reason:"model-abstention"};
 if(!Number.isFinite(p.margin)||p.margin<=0||p.margin<policy.minMargin||p.knownFeatures<policy.minFeatures)
  return {candidate:"abstain",reason:"insufficient-separation"};
 if(policy.agreement.some(kind=>predictions[kind]?.candidate!==p.candidate))
  return {candidate:"abstain",reason:"model-disagreement"};
 return {candidate:p.candidate,reason:"candidate-only"};
}
export function evaluateSemanticSelectivePolicy(observations,policy){
 if(observations.some(o=>o.split!=="validation"))throw Error("Development validation only");
 const rows=observations.map(o=>{
   const p=selectSemanticCandidate(o.predictions,policy);
   return {id:o.id,expected:o.expected,...p};
 });
 const positives=rows.filter(o=>o.expected!=="abstain");
 const negatives=rows.filter(o=>o.expected==="abstain");
 const accepted=rows.filter(o=>o.candidate!=="abstain");
 const correctAccepted=accepted.filter(o=>o.expected===o.candidate).length;
 const wrongAccepted=accepted.length-correctAccepted;
 const unsupportedAccepted=accepted.filter(o=>o.expected==="abstain").length;
 const rejectedSupported=positives.filter(o=>o.candidate==="abstain").length;
 const rejectedUnsupported=negatives.length-unsupportedAccepted;
 const correct=correctAccepted+rejectedUnsupported;
 return {total:rows.length,supported:positives.length,unsupported:negatives.length,accepted:accepted.length,
   correctAccepted,wrongAccepted,unsupportedAccepted,rejectedSupported,rejectedUnsupported,correct,
   coverage:rows.length?accepted.length/rows.length:null,
   acceptedPrecision:accepted.length?correctAccepted/accepted.length:null,
   supportedRecall:positives.length?correctAccepted/positives.length:null,
   unsupportedRejectionRate:negatives.length?rejectedUnsupported/negatives.length:null,
   reasons:Object.fromEntries(["model-abstention","insufficient-separation","model-disagreement","candidate-only"].map(reason=>[reason,rows.filter(r=>r.reason===reason).length])),
   observations:rows};
}
// Non-dominated empirical tradeoffs, not a recommended or chosen policy.
// Minimize wrong accepted and unsupported accepted, maximize correct accepted.
// A reject-all policy is not reported as having perfect precision.
export function semanticSelectiveFrontier(results){
 return results.filter(a=>!results.some(b=>{
   const x=a.evaluation,y=b.evaluation;
   return y.correctAccepted>=x.correctAccepted&&y.wrongAccepted<=x.wrongAccepted&&y.unsupportedAccepted<=x.unsupportedAccepted&&
     (y.correctAccepted>x.correctAccepted||y.wrongAccepted<x.wrongAccepted||y.unsupportedAccepted<x.unsupportedAccepted);
 })).map(r=>r.policy.id);
}
