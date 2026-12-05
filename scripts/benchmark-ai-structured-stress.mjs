import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {structuredStressCases} from "./build-ai-structured-stress.mjs";
import {runCase,stats} from "./benchmark-ai-structured.mjs";
import {runStructuredChallenge} from "./benchmark-ai-structured-challenge.mjs";
export function runStructuredStress(){
 const cases=structuredStressCases();
 const observations=cases.map(runCase);
 const groups=key=>Object.fromEntries([...new Set(observations.map(r=>r[key]))].map(k=>[k,stats(observations.filter(r=>r[key]===k))]));
 const prior=runStructuredChallenge();
 return {schema:"financeos-structured-stress-v1",fixtureSha256:createHash("sha256").update(JSON.stringify(cases)).digest("hex"),
   prior:{original:prior.original,challenge:{fixtureSha256:prior.fixtureSha256,total:prior.total,failed:prior.observations.filter(o=>!o.passed)}},
   total:stats(observations),byScope:groups("scope"),byKind:groups("kind"),observations,
   trainingEligible:false,independentReview:false,syntheticOnly:true,executionAuthorized:false,deployable:false,
   limitations:["New internally authored cases; no independent holdout or release approval.",
   "Manually chosen scopes and synthetic reports; no live account reads or production browser evaluation.",
   "Requests for unsupported calculations, account subsets, historical snapshots or conversions must not silently return unqualified canonical totals.",
   "A failed stress case is diagnostic; no engine tuning in phase 108. A critical flag identifies incorrect or unexpected returned values or contract violations, not executed actions."]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(runStructuredStress(),null,2)+"\n");
