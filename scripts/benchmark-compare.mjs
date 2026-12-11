import { readFileSync } from "node:fs";
import {assertHistoryBenchmarkParity} from "./benchmark-history-evidence.mjs";
const [baselinePath,candidatePath]=process.argv.slice(2);
if(!baselinePath||!candidatePath) throw Error("Usage: node scripts/benchmark-compare.mjs baseline.json candidate.json");
const read=path=>JSON.parse(readFileSync(path,"utf8"));
const baseline=read(baselinePath),candidate=read(candidatePath);
for(const key of ["schemaVersion","fixtureVersion","fixtureMethodology","fixtureAsOf","fixtureCalendarIso","browserEnabled","node","platform","arch","cpu","logicalCpus","samples"])
  if(baseline[key]!==candidate[key])throw Error("Incompatible benchmark environment: "+key);
if(baseline.schemaVersion>=3&&baseline.fixtureAsOf!==null&&baseline.fixtureCalendarIso!==baseline.fixtureAsOf+"T12:00:00.000Z")throw Error("Missing fixed benchmark calendar");
if(baseline.profiles.length!==candidate.profiles.length)throw Error("Profile counts differ");
console.log("# FinanceOS production A/B comparison");
console.log("");
console.log("Baseline: "+baseline.commit+" · Candidate: "+candidate.commit);
console.log("");
console.log("Same runner; sequential baseline then candidate. HTTP full-body latency, not browser rendering. Negative changes indicate reductions.");
if(baseline.fixtureVersion)console.log("Fixture: "+baseline.fixtureVersion+" — "+baseline.fixtureMethodology);
for(const before of baseline.profiles){
  const after=candidate.profiles.find(p=>p.profile===before.profile);
  if(!after||Object.keys(before.counts).length!==Object.keys(after.counts).length||
    Object.entries(before.counts).some(([k,v])=>JSON.stringify(after.counts[k])!==JSON.stringify(v)))
    throw Error("Incompatible fixture: "+before.profile);
  if(Object.keys(before.warm).length!==Object.keys(after.warm).length)
    throw Error("Route counts differ");
  console.log("\n## "+before.profile+" ("+before.counts.transactions+" transactions)\n");
  if(before.counts.providerCounts)console.log("Synthetic investment accounts by provider: "+JSON.stringify(before.counts.providerCounts));
  if(baseline.browserEnabled){
    if(!before.browser?.xirrNumeric||!after.browser?.xirrNumeric||
      !before.browser.keyboardTooltip||!after.browser.keyboardTooltip||
      !before.browser.pointerTooltip||!after.browser.pointerTooltip)
      throw Error("Missing browser validation: "+before.profile);
    if(!Number.isFinite(before.browser.xirrPct)||!Number.isFinite(after.browser.xirrPct)||
      before.browser.xirrPct!==after.browser.xirrPct)
      throw Error("Displayed rounded XIRR differs for "+before.profile+": "+before.browser.xirrPct+" vs "+after.browser.xirrPct);
    if(baseline.schemaVersion>=6){
      assertHistoryBenchmarkParity(before.browser,after.browser,before.profile);
      console.log("Rendered reconstruction path, axes and all five shared price coverage cells match ("+before.browser.historyPriceRows+" assets); candidate quantity-evidence column independently verified.");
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
  if(baseline.schemaVersion>=8){
    const path="/api/export/ai-context";
    const contract=p=>{
      const first=p.firstVisit[path]?.aiContext;
      const warm=p.warm[path]?.raw;
      if(!first||!warm||warm.length!==baseline.samples||warm.some(r=>JSON.stringify(r.aiContext)!==JSON.stringify(first)))
        throw Error("Missing or inconsistent AI context benchmark evidence: "+p.profile);
      return first;
    };
    const b=contract(before),c=contract(after);
    console.log("\nAI export contract: "+b.schema+" → "+c.schema+"; transactions "+b.transactions+" → "+c.transactions+", journal "+b.journal+" → "+c.journal+".");
    if(baseline.schemaVersion>=9){
      for(const row of [b,c]){
        for(const key of ["cashFlowCategories","cashFlowSources"]){
          const value=row[key];
          if(value!==null&&(!Number.isInteger(value)||value<0))throw Error("Invalid AI scope evidence: "+key);
        }
        if(typeof row.portfolioIdentifiersAliased!=="boolean")throw Error("Missing AI alias evidence");
      }
      console.log("Cash-flow category rows: "+(b.cashFlowCategories??"n/a")+" → "+(c.cashFlowCategories??"n/a")+"; source rows: "+(b.cashFlowSources??"n/a")+" → "+(c.cashFlowSources??"n/a")+".");
      console.log("Export-local portfolio identifiers: "+b.portfolioIdentifiersAliased+" → "+c.portfolioIdentifiersAliased+".");
    }
    const scopeChanged=b.schema!==c.schema||b.transactions!==c.transactions||b.journal!==c.journal||b.providerDetails!==c.providerDetails||b.cashFlowCategories!==c.cashFlowCategories||b.cashFlowSources!==c.cashFlowSources||b.portfolioIdentifiersAliased!==c.portfolioIdentifiersAliased;
    if(scopeChanged)console.log("Default AI export scope or identifier policy changed; AI route latency and byte deltas are not pure algorithm speedups.");
    else console.log("Recorded AI export scope matches; this is not a proof of complete payload equality.");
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
  if(baseline.schemaVersion>=7){
    const bm=before.memory,cm=after.memory;
    if(!bm||!cm||bm.scope!=="linux-next-cli-process"||cm.scope!==bm.scope)
      throw Error("Missing or incompatible process memory report");
    const mib=n=>n===null||n===undefined?"n/a":(n/1048576).toFixed(1);
    console.log("\nServer process memory (MiB; Linux RSS, not heap or process tree):\n");
    console.log("| Route | Baseline median RSS | Candidate median RSS | Δ RSS | Samples B/C |");
    console.log("|---|---:|---:|---:|---:|");
    for(const route of Object.keys(before.warm)){
      const b=bm.warm[route],c=cm.warm[route];
      if(!b||!c||b.expected!==baseline.samples||c.expected!==candidate.samples||
        b.raw?.length!==b.expected||c.raw?.length!==c.expected||
        b.observed!==b.raw.filter(x=>x!==null).length||c.observed!==c.raw.filter(x=>x!==null).length)
        throw Error("Invalid memory observations: "+route);
      const comparable=b.observed===b.expected&&c.observed===c.expected;
      const br=b.rss?.median,cr=c.rss?.median;
      console.log("| "+[route,mib(br),mib(cr),comparable?delta(br,cr):"n/a",b.observed+"/"+c.observed].join(" | ")+" |");
    }
    console.log("\n| Lifetime RSS high-water mark | Baseline MiB | Candidate MiB | Δ |");
    console.log("|---|---:|---:|---:|");
    for(const [key,label] of [["httpFinal","After HTTP workload"],["browserFinal","After browser workload"]]){
      const old=bm[key]?.highWaterBytes,next=cm[key]?.highWaterBytes;
      console.log("| "+[label,mib(old),mib(next),old&&next?delta(old,next):"n/a"].join(" | ")+" |");
    }
  }
}
