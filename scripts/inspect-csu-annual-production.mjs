import {fetchCsuAnnualCpi} from "../lib/server/csu-annual-cpi-fetch.mjs";
import {createCsuAnnualCpiCache} from "../lib/server/csu-annual-cpi-cache.mjs";
import {availableCzechAnnualCpi} from "../lib/shared/czech-annual-cpi.ts";

// Only the fixed public ČSÚ endpoint is accessed. No database or credentials.
// Compare against the independently verified bundled reference, but report a
// discrepancy rather than silently accepting it as equivalent.
let result;
const cache=createCsuAnnualCpiCache({load:async options=>{
  result=await fetchCsuAnnualCpi(options);
  return result;
}});
const snapshot=await cache.get({refresh:true});
const rows=snapshot.data?.rows??[];
const reference=availableCzechAnnualCpi(result?.checkedAt?.slice(0,10)??"");
const discrepancies=reference.filter(r=>rows.find(x=>x.year===r.year)?.ratePct!==r.ratePct)
  .map(r=>({year:r.year,bundledRatePct:r.ratePct,observedRatePct:rows.find(x=>x.year===r.year)?.ratePct??null}));
const report={
  format:"financeos-csu-annual-production-canary-v1",
  status:snapshot.status,
  transportStatus:result?.status??"unavailable",
  httpStatus:result?.httpStatus??null,
  checkedAt:result?.checkedAt??null,
  dataset:snapshot.data?.dataset??null,
  selection:snapshot.data?.selection??null,
  updated:snapshot.data?.updated??null,
  firstYear:rows[0]?.year??null,lastYear:rows.at(-1)?.year??null,
  rowCount:rows.length,bundledComparisonCount:reference.length,discrepancies
};
console.log(JSON.stringify(report,null,2));
if(snapshot.status!=="fresh"||reference.length!==6||discrepancies.length>0)process.exitCode=1;
