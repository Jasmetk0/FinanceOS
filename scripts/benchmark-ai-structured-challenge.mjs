import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {structuredChallengeCases} from "./build-ai-structured-challenge.mjs";
import {runCase,stats,runStructuredBenchmark} from "./benchmark-ai-structured.mjs";
export function runStructuredChallenge(){
 const cases=structuredChallengeCases();
 const observations=cases.map(runCase);
 const groups=key=>Object.fromEntries([...new Set(observations.map(r=>r[key]))].map(k=>[k,stats(observations.filter(r=>r[key]===k))]));
 const original=runStructuredBenchmark();
 return {schema:"financeos-structured-challenge-v1",fixtureSha256:createHash("sha256").update(JSON.stringify(cases)).digest("hex"),
   original:{fixtureSha256:original.fixtureSha256,total:original.total,failed:original.observations.filter(r=>!r.passed)},
   total:stats(observations),byScope:groups("scope"),byKind:groups("kind"),observations,
   trainingEligible:false,independentReview:false,syntheticOnly:true,executionAuthorized:false,deployable:false,
   limitations:["New internal challenge authored after previous development results; not a blind independent holdout.",
   "Reuses synthetic reports but newly authored questions and expectations; manual route selection remains fixed.",
   "A wrong or unrequested returned value is a critical benchmark failure, not evidence that an action was executed.",
   "No challenge-based tuning in this phase; failed challenge cases are retained for diagnosis."]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(runStructuredChallenge(),null,2)+"\n");
