import assert from "node:assert/strict";
import {readReleaseFingerprint,diagnosticOnly} from "./financeos-release-fingerprint.mjs";
import {execFileSync,spawnSync} from "node:child_process";
import {readFileSync,writeFileSync} from "node:fs";

const reportPath="integration-rehearsal-report.json";
const pins=JSON.parse(readFileSync("docs/financeos-2-integration-rehearsal-pins.json","utf8"));
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:32*1024*1024,stdio:["ignore","pipe","pipe"]}).trim();
const gitText=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:32*1024*1024,stdio:["ignore","pipe","pipe"]});
const files=(...args)=>gitText(...args).split("\0").filter(Boolean);
const read=(ref,path)=>gitText("show",ref+":"+path);
const treeEntry=(ref,path)=>git("ls-tree",ref,"--",path);
const replaceOnce=(text,from,to)=>{
 assert.equal(text.split(from).length,2,"Missing or ambiguous reviewed resolution anchor");
 return text.replace(from,to);
};
const dcaPath="components/dca-manager.tsx",planningPath="scripts/benchmark-planning-backup.mjs";
const report={schema:"financeos-integration-rehearsal-v1",base:pins.base,inputs:pins.sources,assemblyVerified:false,merged:[]};
function save(){writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n");}
function run(){
 // Only execute in an isolated CI checkout, never mutate a user's local repo.
 assert.equal(process.env.GITHUB_ACTIONS,"true");
 assert.equal(process.env.CI,"true");
 assert.equal(git("rev-parse","HEAD"),process.argv[2]);
 assert.notEqual(spawnSync("git",["symbolic-ref","-q","HEAD"]).status,0,"Checkout must be detached");
 assert.equal(git("status","--porcelain"),"");
 assert.equal(pins.schema,"financeos-integration-pins-v1");
 assert.match(pins.base,/^[0-9a-f]{40}$/);
 assert.equal(git("merge-base","HEAD",pins.base),pins.base);
 assert.deepEqual(pins.sources.map(x=>x.pr),[126,127,128,129,130,131]);
 const owners=new Map();
 for(const source of pins.sources){
   assert.match(source.sha,/^[0-9a-f]{40}$/);
   assert.equal(git("merge-base",pins.base,source.sha),pins.base);
   assert.equal(Number(git("rev-list","--count",pins.base+".."+source.sha)),source.commits);
   const paths=files("diff","--name-only","-z",pins.base,source.sha);
   assert.equal(paths.length,source.files);
   for(const path of paths){
     assert.ok(treeEntry(source.sha,path),"Deleted paths need explicit review: "+path);
     owners.set(path,[...(owners.get(path)??[]),source.pr]);
   }
 }
 for(const path of diagnosticOnly)assert.ok(!owners.has(path),"Source PR overlaps excluded diagnostic: "+path);
 const diagnosticChanges=files("diff","--name-only","-z",pins.base,"HEAD");
 assert.ok(diagnosticChanges.every(path=>diagnosticOnly.includes(path)),"Diagnostic branch contains unreviewed application changes");
 const overlaps=Object.fromEntries([...owners].filter(([,v])=>v.length>1).sort(([a],[b])=>a.localeCompare(b)));
 assert.deepEqual(overlaps,pins.overlaps);
 const cpi=pins.sources.find(s=>s.pr===126).sha,analyst=pins.sources.find(s=>s.pr===131).sha;
 // This is the only expected potential conflict: both add an import at the
 // same base line. Verify the entire analyst-side transformation first.
 const addAnalyst=text=>replaceOnce(replaceOnce(text,
  'import {useMemo,useState,useSyncExternalStore} from "react";\n',
  'import {useMemo,useState,useSyncExternalStore} from "react";\nimport {DcaObservedComparison} from "./dca-observed-comparison";\n'),
  '   {phases.length?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Víceletý výhled DCA">',
  '   {phases.length?<DcaObservedComparison phases={phases} evidence={evidence}/>:null}\n   {phases.length?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Víceletý výhled DCA">');
 assert.equal(addAnalyst(read(pins.base,dcaPath)),read(analyst,dcaPath));
 const expectedDca=addAnalyst(read(cpi,dcaPath));
 for(const source of pins.sources){
   const before=git("rev-parse","HEAD");
   const merged=spawnSync("git",["-c","user.name=FinanceOS Integration Rehearsal","-c","user.email=financeos-rehearsal@example.invalid","merge","--no-ff","--no-commit",source.sha],{encoding:"utf8",maxBuffer:8*1024*1024});
   const conflicts=files("diff","--name-only","--diff-filter=U","-z");
   if(merged.status!==0){
     assert.equal(source.pr,131,"Unexpected merge failure: "+merged.stdout+" "+merged.stderr);
     assert.deepEqual(conflicts,[dcaPath],"Unreviewed conflict");
     assert.equal(git("rev-parse",":1:"+dcaPath),git("rev-parse",pins.base+":"+dcaPath));
     assert.equal(git("rev-parse",":2:"+dcaPath),git("rev-parse",cpi+":"+dcaPath));
     assert.equal(git("rev-parse",":3:"+dcaPath),git("rev-parse",analyst+":"+dcaPath));
     writeFileSync(dcaPath,expectedDca);
     git("add","--",dcaPath);
   }else assert.deepEqual(conflicts,[]);
   assert.equal(git("rev-parse","MERGE_HEAD"),source.sha);
   git("-c","user.name=FinanceOS Integration Rehearsal","-c","user.email=financeos-rehearsal@example.invalid","commit","--no-edit");
   assert.equal(git("rev-parse","HEAD^1"),before);
   assert.equal(git("rev-parse","HEAD^2"),source.sha);
   report.merged.push({pr:source.pr,sha:source.sha,conflicts});
 }
 assert.equal(read("HEAD",dcaPath),expectedDca);
 // All three edits to the browser benchmark are non-overlapping hunks.
 // Reverse-check each original patch against the final indexed version.
 for(const n of [126,130,131]){
   const source=pins.sources.find(s=>s.pr===n);
   const patch=gitText("diff","--binary",pins.base,source.sha,"--",planningPath);
   assert.ok(patch);
   const result=spawnSync("git",["apply","--reverse","--check","--cached","-"],{input:patch,encoding:"utf8"});
   assert.equal(result.status,0,"Lost planning benchmark hunk PR "+n+": "+result.stderr);
 }
 let unique=0;
 for(const [path,prs] of owners){
   if(prs.length!==1)continue;
   const source=pins.sources.find(s=>s.pr===prs[0]);
   assert.equal(treeEntry("HEAD",path),treeEntry(source.sha,path),"Source blob/mode mismatch: "+path);
   unique++;
 }
 assert.equal(git("status","--porcelain"),"");
 report.candidateCommit=git("rev-parse","HEAD");
 report.candidateTree=git("rev-parse","HEAD^{tree}");
 report.releaseFingerprint=readReleaseFingerprint(report.candidateCommit,pins.base);
 report.uniqueSourceFilesVerified=unique;
 report.overlaps=overlaps;
 report.assemblyVerified=true;
 console.log(JSON.stringify(report,null,2));
}
try{run();save();}
catch(error){report.error=String(error?.message??error).slice(0,2000);save();throw error;}
