import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdtempSync,copyFileSync,mkdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";

const out=resolve("dependency-security-evidence","candidate");
mkdirSync(out,{recursive:true});
const input=JSON.parse(readFileSync("package.json","utf8"));
const oldLockText=readFileSync("package-lock.json","utf8"),oldLock=JSON.parse(oldLockText);
const hash=value=>createHash("sha256").update(value).digest("hex");
const baselineAudit=JSON.parse(readFileSync("dependency-security-evidence/summary.json","utf8"));
assert.equal(hash(oldLockText),baselineAudit.lockSha256);
const oldNext=input.dependencies.next;
const recommendation=baselineAudit.scopes.production.findings.find(f=>f.name==="next")?.fixAvailable;
assert.deepEqual(recommendation,{name:"next",version:"16.5.0",isSemVerMajor:false},"registry recommendation changed; review rather than guess");
assert.equal(oldNext,"16.3.6");
assert.equal(input.devDependencies["eslint-config-next"],oldNext);
for(const scope of ["production","all"]){
 for(const finding of baselineAudit.scopes[scope].findings)
  console.log("BASELINE_ADVISORY "+JSON.stringify({scope,name:finding.name,via:finding.via,range:finding.range,fix:finding.fixAvailable}));
}
const dir=mkdtempSync(join(tmpdir(),"financeos-dependency-candidate-"));
function run(args,allowed=[0]){
 const r=spawnSync("npm",args,{cwd:dir,encoding:"utf8",timeout:180000,maxBuffer:32*1024*1024,env:{...process.env,NPM_CONFIG_IGNORE_SCRIPTS:"true",NPM_CONFIG_FUND:"false"}});
 if(r.error||!allowed.includes(r.status))throw Error("npm "+args.join(" ")+" failed: "+String(r.stderr).slice(-2000));
 return r.stdout;
}
function audit(scope,stage){
 const text=run(["audit","--json","--package-lock-only","--ignore-scripts",...(scope==="production"?["--omit=dev"]:[])],[0,1]);
 const report=JSON.parse(text);
 assert.equal(report.auditReportVersion,2);
 assert.ok(!report.error&&report.vulnerabilities&&report.metadata?.vulnerabilities);
 const counts=report.metadata.vulnerabilities;
 assert.equal(Object.keys(report.vulnerabilities).length,counts.total);
 writeFileSync(join(out,stage+"-"+scope+".json"),text);
 console.log("CANDIDATE_AUDIT "+JSON.stringify({stage,scope,counts,findings:Object.entries(report.vulnerabilities).map(([name,v])=>({name,severity:v.severity,via:v.via,fixAvailable:v.fixAvailable}))}));
 return counts;
}
try{
 copyFileSync("package.json",join(dir,"package.json"));
 copyFileSync("package-lock.json",join(dir,"package-lock.json"));
 const expected=structuredClone(input);
 expected.dependencies.next=recommendation.version;
 expected.devDependencies["eslint-config-next"]=recommendation.version;
 // Only two direct pins may change. npm resolves the real registry lock;
 // no fabricated integrity, no force, no package scripts or installation.
 writeFileSync(join(dir,"package.json"),JSON.stringify(expected,null,2)+"\n");
 run(["install","--package-lock-only","--ignore-scripts","--no-audit"]);
 audit("production","direct-update");audit("all","direct-update");
 // Try only compatible transitive repairs; no --force.
 const fixOutput=run(["audit","fix","--package-lock-only","--ignore-scripts","--json"],[0,1]);
 writeFileSync(join(out,"audit-fix.json"),fixOutput);
 const pkgText=readFileSync(join(dir,"package.json"),"utf8"),lockText=readFileSync(join(dir,"package-lock.json"),"utf8");
 assert.deepEqual(JSON.parse(pkgText),expected,"automatic fix changed direct manifest");
 const lock=JSON.parse(lockText);
 assert.equal(lock.lockfileVersion,oldLock.lockfileVersion);
 assert.equal(lock.packages[""].dependencies.next,recommendation.version);
 assert.equal(lock.packages[""].devDependencies["eslint-config-next"],recommendation.version);
 const production=audit("production","final"),all=audit("all","final");
 assert.equal(hash(readFileSync("package-lock.json","utf8")),baselineAudit.lockSha256,"source lock changed");
 assert.deepEqual(JSON.parse(readFileSync("package.json","utf8")),input);
 writeFileSync(join(out,"package.json"),pkgText);
 writeFileSync(join(out,"package-lock.json"),lockText);
 // Machine-readable delta for independent reconstruction and review.
 // Keep full candidate artifacts even if it is not release-worthy.
 const changed=Object.entries(lock.packages).filter(([key,value])=>JSON.stringify(oldLock.packages[key])!==JSON.stringify(value));
 const removed=Object.keys(oldLock.packages).filter(key=>!(key in lock.packages));
 const metadata={baseLockSha256:baselineAudit.lockSha256,candidateLockSha256:hash(lockText),candidateManifestSha256:hash(pkgText),production,all,changedCount:changed.length,removedCount:removed.length,topLevel:Object.fromEntries(Object.entries(lock).filter(([key])=>key!=="packages")),packageOrder:Object.keys(lock.packages),removed};
 writeFileSync(join(out,"delta.json"),JSON.stringify({metadata,changed},null,2)+"\n");
 console.log("CANDIDATE_METADATA "+JSON.stringify(metadata));
 for(const entry of changed)console.log("CANDIDATE_PACKAGE "+JSON.stringify(entry));
 console.log("Candidate generated only; source unchanged. Review diff and run full CI before merging.");
 if(production.critical>0||production.high>0)throw Error("Unresolved high/critical production findings");
}finally{rmSync(dir,{recursive:true,force:true});}
