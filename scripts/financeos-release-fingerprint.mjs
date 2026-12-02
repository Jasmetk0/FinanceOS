import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";

// Only named verification-only additions are excluded. Never ignore an
// entire directory or application glob: those may contain release changes.
export const diagnosticOnly=Object.freeze([
 "docs/financeos-2-integration-rehearsal-pins.json",
 "docs/FINANCEOS_2_COMBINED_EVIDENCE_20261202.md",
 "scripts/rehearse-financeos-2-integration.mjs",
 "scripts/rehearse-stable-production.mjs",
 "scripts/rehearse-cross-version.mjs",
 "scripts/financeos-release-fingerprint.mjs",
 "tests/financeos-release-fingerprint.test.mjs",
 ".github/workflows/financeos-2-integration-rehearsal.yml",
 ".github/workflows/financeos-2-combined-performance.yml",
 ".github/workflows/financeos-2-combined-risk.yml",
 ".github/workflows/financeos-2-cross-version.yml",
 ".github/workflows/financeos-2-evidence-parity.yml",
 ".github/workflows/financeos-2-analyst-review.yml",
 "scripts/rehearse-analyst-review.mjs",
 "scripts/rehearse-installed-launcher.ps1",
 "scripts/rehearse-launcher-fixture.mjs",
 ".github/workflows/financeos-2-installed-launcher.yml",
 ".github/workflows/financeos-2-real-local-model.yml",
 "scripts/rehearse-real-local-model.mjs",
 "scripts/rehearse-real-local-model.sh",
]);
const excluded=new Set(diagnosticOnly);
export function fingerprintTreeEntries(entries,baselineEntries){
 const parse=entry=>{
   const match=/^([0-7]{6}) (blob|commit) ([a-f0-9]{40})\t([^\0]+)$/.exec(entry);
   assert.ok(match,"Invalid Git tree entry");
   return {path:match[4],entry};
 };
 const baseline=new Set(baselineEntries.map(v=>parse(v).path));
 for(const path of excluded)assert.ok(!baseline.has(path),"Diagnostic exclusion exists in baseline: "+path);
 const seen=new Set(),release=[],diagnostics=[];
 for(const raw of entries){
   const {path,entry}=parse(raw);
   assert.ok(!seen.has(path),"Duplicate tree path");
   seen.add(path);
   (excluded.has(path)?diagnostics:release).push(entry);
 }
 release.sort((a,b)=>a<b?-1:a>b?1:0);
 diagnostics.sort((a,b)=>a<b?-1:a>b?1:0);
 const sha256=createHash("sha256").update(release.join("\0")+"\0","utf8").digest("hex");
 return {schema:"financeos-release-fingerprint-v1",sha256,releaseFiles:release.length,diagnosticFiles:diagnostics.length};
}
export function readReleaseFingerprint(ref,base){
 for(const value of [ref,base])assert.match(value,/^[a-f0-9]{40}$/);
 const tree=sha=>execFileSync("git",["ls-tree","-r","-z",sha],{encoding:"utf8",maxBuffer:32*1024*1024}).split("\0").filter(Boolean);
 return fingerprintTreeEntries(tree(ref),tree(base));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assert.equal(process.argv.length,4);
 console.log(JSON.stringify(readReleaseFingerprint(process.argv[2],process.argv[3]),null,2));
}
