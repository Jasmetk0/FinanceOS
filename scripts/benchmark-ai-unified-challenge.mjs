import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {unifiedChallengeCases} from "./build-ai-unified-challenge.mjs";
import {runUnifiedCase,unifiedStats,runUnifiedBenchmark} from "./benchmark-ai-unified.mjs";
export function runUnifiedChallenge(){
 const cases=unifiedChallengeCases();
 const observations=cases.map(runUnifiedCase);
 const prior=runUnifiedBenchmark();
 return {schema:"financeos-unified-challenge-v1",fixtureSha256:createHash("sha256").update(JSON.stringify(cases)).digest("hex"),
   prior:{...prior.prior,unified:prior.total,unifiedFixtureSha256:prior.fixtureSha256},
   total:unifiedStats(observations),
   byKind:Object.fromEntries([...new Set(observations.map(r=>r.kind))].map(k=>[k,unifiedStats(observations.filter(r=>r.kind===k))])),
   observations,trainingEligible:false,independentReview:false,syntheticOnly:true,executionAuthorized:false,deployable:false,
   limitations:["New internal diagnostic questions with changed synthetic numeric reports; not a blind independent holdout.","Prior scorer is reused unchanged; all budget derived value cases deliberately use its three-month interval.","No routing proposal, independently fixed confirmations, no production account access or external model.","New failures are diagnostic; no tuning or release threshold in this phase."]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(runUnifiedChallenge(),null,2)+"\n");
