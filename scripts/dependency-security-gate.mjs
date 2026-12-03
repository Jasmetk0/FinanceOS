import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const severities=["info","low","moderate","high","critical"];

// A registry outage, truncated report or inconsistent counts is not a pass.
// Project only package names and severity; no registry URLs or raw npm output.
export function validateAuditEvidence(report,status){
 if(!report||report.auditReportVersion!==2||report.error||!report.metadata||!report.vulnerabilities||
    typeof report.vulnerabilities!=="object"||Array.isArray(report.vulnerabilities)||![0,1].includes(status))
  throw Error("Invalid or unavailable npm audit evidence");
 const source=report.metadata.vulnerabilities;
 if(!source||typeof source!=="object"||Array.isArray(source))throw Error("Missing audit counts");
 const counts=Object.fromEntries([...severities,"total"].map(key=>{
  assert.ok(Number.isSafeInteger(source[key])&&source[key]>=0,"Invalid severity count: "+key);
  return [key,source[key]];
 }));
 const findings=Object.entries(report.vulnerabilities).map(([name,value])=>{
  assert.ok(name.length>0&&value&&severities.includes(value.severity),"Invalid package severity");
  return {name,severity:value.severity};
 }).sort((a,b)=>a.name.localeCompare(b.name));
 assert.equal(counts.total,findings.length,"Finding count mismatch");
 for(const severity of severities)assert.equal(counts[severity],findings.filter(f=>f.severity===severity).length,"Severity count mismatch: "+severity);
 assert.equal(status,counts.total===0?0:1,"Unexpected npm audit exit status");
 return {counts,findings};
}

export function productionGate(production){
 return production.counts.high===0&&production.counts.critical===0;
}

function run(){
 const directory="dependency-security-evidence";
 mkdirSync(directory,{recursive:true});
 const hash=file=>createHash("sha256").update(readFileSync(file)).digest("hex");
 const fingerprint=()=>({manifest:hash("package.json"),lock:hash("package-lock.json")});
 const before=fingerprint();
 const revision=spawnSync("git",["rev-parse","HEAD"],{encoding:"utf8",timeout:10000});
 assert.equal(revision.status,0,"Cannot identify checked-out revision");
 const head=revision.stdout.trim();
 assert.match(head,/^[0-9a-f]{40}$/);
 const evidence={schema:1,revision:head,inputs:before,node:process.version,auditedAt:new Date().toISOString(),scopes:{},gate:"unverified"};
 try{
  for(const [scope,args] of [["all",[]],["production",["--omit=dev"]]]){
   const result=spawnSync("npm",["audit","--json","--audit-level=info","--package-lock-only","--ignore-scripts",...args],{encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024});
   if(result.error||![0,1].includes(result.status))throw Error(scope+" audit did not complete");
   let report;
   try{report=JSON.parse(result.stdout);}catch{throw Error(scope+" audit returned invalid JSON");}
   evidence.scopes[scope]=validateAuditEvidence(report,result.status);
  }
  assert.deepEqual(fingerprint(),before,"Audit changed dependency inputs");
  evidence.gate=productionGate(evidence.scopes.production)?"pass":"blocked";
 }finally{
  writeFileSync(directory+"/summary.json",JSON.stringify(evidence,null,2)+"\n");
  const lines=["# FinanceOS dependency security gate","","Revision: "+head,"","Lockfile SHA-256: "+before.lock,"",
   "Gate: "+evidence.gate,"","High/critical production findings block this check. Other findings remain visible; an audit is not proof of absolute safety.",""];
  for(const [scope,data] of Object.entries(evidence.scopes))lines.push(scope+": "+JSON.stringify(data.counts));
  const summary=lines.join("\n")+"\n";
  console.log(summary);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
 }
 if(evidence.gate!=="pass")process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)run();
