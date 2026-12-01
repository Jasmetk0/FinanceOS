import { readFileSync } from "node:fs";
const [baselinePath,candidatePath]=process.argv.slice(2);
if(!baselinePath||!candidatePath) throw Error("Usage: node scripts/benchmark-compare.mjs baseline.json candidate.json");
const read=path=>JSON.parse(readFileSync(path,"utf8"));
const baseline=read(baselinePath),candidate=read(candidatePath);
for(const key of ["schemaVersion","fixtureAsOf","fixtureCalendarIso","browserEnabled","node","platform","arch","cpu","logicalCpus","samples"])
  if(baseline[key]!==candidate[key])throw Error("Incompatible benchmark environment: "+key);
if(baseline.schemaVersion>=3&&baseline.fixtureAsOf!==null&&baseline.fixtureCalendarIso!==baseline.fixtureAsOf+"T12:00:00.000Z")throw Error("Missing fixed benchmark calendar");
if(baseline.profiles.length!==candidate.profiles.length)throw Error("Profile counts differ");
console.log("# FinanceOS production A/B comparison");
console.log("");
console.log("Baseline: "+baseline.commit+" · Candidate: "+candidate.commit);
console.log("");
console.log("Same runner; sequential baseline then candidate. HTTP full-body latency, not browser rendering. Negative changes indicate reductions.");
for(const before of baseline.profiles){
  const after=candidate.profiles.find(p=>p.profile===before.profile);
  if(!after||Object.keys(before.counts).length!==Object.keys(after.counts).length||
    Object.entries(before.counts).some(([k,v])=>after.counts[k]!==v))
    throw Error("Incompatible fixture: "+before.profile);
  if(Object.keys(before.warm).length!==Object.keys(after.warm).length)
    throw Error("Route counts differ");
  console.log("\n## "+before.profile+" ("+before.counts.transactions+" transactions)\n");
  if(baseline.browserEnabled){
    if(!before.browser?.xirrNumeric||!after.browser?.xirrNumeric||
      !before.browser.keyboardTooltip||!after.browser.keyboardTooltip||
      !before.browser.pointerTooltip||!after.browser.pointerTooltip)
      throw Error("Missing browser validation: "+before.profile);
    if(!Number.isFinite(before.browser.xirrPct)||!Number.isFinite(after.browser.xirrPct)||
      before.browser.xirrPct!==after.browser.xirrPct)
      throw Error("Displayed rounded XIRR differs for "+before.profile+": "+before.browser.xirrPct+" vs "+after.browser.xirrPct);
    if(baseline.schemaVersion>=6){
      if(!/^[a-f0-9]{64}$/.test(before.browser.historyRenderDigest??"")||before.browser.historyRenderDigest!==after.browser.historyRenderDigest||before.browser.historyPriceRows!==after.browser.historyPriceRows||before.browser.historyPriceRows<=0)
        throw Error("Rendered priced history differs for "+before.profile);
      console.log("Rendered reconstruction path, axes and coverage rows match ("+before.browser.historyPriceRows+" assets).");
    }
    console.log("Browser validation: equal displayed XIRR ("+before.browser.xirrPct+"%), metric switching, keyboard and pointer tooltip passed in both versions. Browser timings are individual automation actions, not FPS.");
    console.log("");
  }
  console.log("| Route | Baseline median ms | Candidate median ms | Δ latency | Baseline bytes | Candidate bytes | Δ bytes |");
  console.log("|---|---:|---:|---:|---:|---:|---:|");
  const delta=(old,next)=>{
    if(!Number.isFinite(old)||!Number.isFinite(next)||old<=0||next<=0)throw Error("Invalid metric");
    return ((next/old-1)*100).toFixed(1)+"%";
  };
  for(const [route,b] of Object.entries(before.warm)){
    const c=after.warm[route];if(!c)throw Error("Missing route "+route);
    const bm=b.totalMs.median,cm=c.totalMs.median,bb=b.responseBytes.median,cb=c.responseBytes.median;
    console.log("| "+[route,bm.toFixed(1),cm.toFixed(1),delta(bm,cm),bb,cb,delta(bb,cb)].join(" | ")+" |");
  }
  if(baseline.schemaVersion>=6){
    console.log("\nFirst visit (shared process, route order preserved; not isolated cold starts):\n");
    console.log("| Route | Baseline ms | Candidate ms | Δ latency |");
    console.log("|---|---:|---:|---:|");
    for(const route of Object.keys(before.warm)){
      const old=before.firstVisit[route]?.totalMs,next=after.firstVisit[route]?.totalMs;
      console.log("| "+[route,old.toFixed(1),next.toFixed(1),delta(old,next)].join(" | ")+" |");
    }
  }
}
