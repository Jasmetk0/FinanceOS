import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from "node:fs";
import assert from "node:assert/strict";

const directory="dependency-security-evidence";
mkdirSync(directory,{recursive:true});
const hash=file=>createHash("sha256").update(readFileSync(file)).digest("hex");
const revision=spawnSync("git",["rev-parse","HEAD"],{encoding:"utf8"});
const npm=spawnSync("npm",["--version"],{encoding:"utf8"});
assert.equal(revision.status,0);assert.equal(npm.status,0);
const before={package:hash("package.json"),lock:hash("package-lock.json")};
const evidence={schema:1,revision:revision.stdout.trim(),node:process.version,npm:npm.stdout.trim(),lockSha256:before.lock,auditedAt:new Date().toISOString(),scopes:{}};
const lock=JSON.parse(readFileSync("package-lock.json","utf8"));
const lines=["# FinanceOS dependency security evidence","","Revision: "+evidence.revision,"","Lockfile SHA-256: "+before.lock,"","Read-only registry audit. Findings are not proof of exploitability; a successful diagnostic run is not security clearance."];
for(const [scope,args] of [["all",[]],["production",["--omit=dev"]]]){
 const result=spawnSync("npm",["audit","--json","--package-lock-only","--ignore-scripts",...args],{encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024});
 writeFileSync(directory+"/"+scope+".json",result.stdout??"");
 // npm returns 1 for findings, but network/registry errors also use nonzero
 // statuses. Only a structurally valid audit report is accepted.
 if(result.error||![0,1].includes(result.status))throw Error(scope+" audit did not complete");
 let report;
 try{report=JSON.parse(result.stdout);}catch{throw Error(scope+" audit returned invalid JSON");}
 if(report.error||!report.vulnerabilities||!report.metadata?.vulnerabilities||report.auditReportVersion!==2)
  throw Error(scope+" audit is missing registry evidence");
 const counts=report.metadata.vulnerabilities;
 for(const key of ["info","low","moderate","high","critical","total"])
  assert.ok(Number.isInteger(counts[key])&&counts[key]>=0,scope+" invalid count "+key);
 assert.equal(counts.total,counts.info+counts.low+counts.moderate+counts.high+counts.critical);
 assert.equal(Object.keys(report.vulnerabilities).length,counts.total);
 if(counts.total>0)assert.equal(result.status,1);
 evidence.scopes[scope]={counts,dependencies:report.metadata.dependencies,findings:Object.entries(report.vulnerabilities).map(([name,v])=>({name,severity:v.severity,isDirect:v.isDirect,range:v.range,nodes:v.nodes.map(path=>({path,version:lock.packages?.[path]?.version??null})),via:v.via.map(entry=>typeof entry==="string"?{dependency:entry}:{source:entry.source,title:entry.title,url:entry.url,severity:entry.severity,range:entry.range}),effects:v.effects,fixAvailable:v.fixAvailable}))};
 lines.push("","## "+scope,"","Counts: "+JSON.stringify(counts),"","| Package | Severity | Direct | Locked versions | Proposed fix |","|---|---|---|---|---|");
 const safe=value=>String(value).replace(/[|\r\n]/g," ");
 for(const f of evidence.scopes[scope].findings)lines.push("| "+[f.name,f.severity,f.isDirect,[...new Set(f.nodes.map(n=>n.version??"unknown"))].join(", "),JSON.stringify(f.fixAvailable)].map(safe).join(" | ")+" |");
}
assert.deepEqual({package:hash("package.json"),lock:hash("package-lock.json")},before,"audit changed dependency inputs");
writeFileSync(directory+"/summary.json",JSON.stringify(evidence,null,2)+"\n");
lines.push("","Both audits completed. No automatic dependency upgrades were performed.");
const summary=lines.join("\n")+"\n";
writeFileSync(directory+"/summary.md",summary);
console.log(summary);
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
