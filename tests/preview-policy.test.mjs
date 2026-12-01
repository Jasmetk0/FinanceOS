import test from "node:test";
import assert from "node:assert/strict";
import {isPreviewMode,previewProviderBlock,isPreviewDemoBackup,previewDemoRestoreBlock} from "../lib/server/preview-policy.ts";
test("normal mode preserves provider APIs; exact preview flag blocks them",async()=>{
 for(const env of [{},{FINANCEOS_PREVIEW:"0"},{FINANCEOS_PREVIEW:"true"}]){
   assert.equal(isPreviewMode(env),false);
   assert.equal(previewProviderBlock(env),null);
 }
 const env={FINANCEOS_PREVIEW:"1"};
 assert.equal(isPreviewMode(env),true);
 const response=previewProviderBlock(env);
 assert.equal(response.status,403);
 assert.equal(response.headers.get("cache-control"),"private, no-store");
 assert.equal((await response.json()).code,"PREVIEW_PROVIDER_DISABLED");
});
import {buildPreviewDemo} from "../scripts/preview-demo-fixture.mjs";

test("stable restore rejects generated and re-exported preview demo backups",async()=>{
 const original=buildPreviewDemo("2026-12-01");
 const reexport={version:2,accounts:original.accounts,transactions:original.transactions};
 for(const input of [original,reexport,{version:1,snapshots:original.snapshots},{version:1,transactions:[original.transactions[0]]}]){
   assert.equal(isPreviewDemoBackup(input),true);
   assert.equal(previewDemoRestoreBlock(input,{FINANCEOS_PREVIEW:"1"}),null);
   const response=previewDemoRestoreBlock(input,{FINANCEOS_PREVIEW:"0"});
   assert.equal(response.status,403);
   assert.equal((await response.json()).code,"PREVIEW_DEMO_RESTORE_DISABLED");
 }
 for(const input of [null,[],{synthetic:true},{version:2,accounts:[{id:"user-account"}]},{version:1,transactions:[null,3,{id:"normal-deposit-0"}]}]){
   assert.equal(isPreviewDemoBackup(input),false);
   assert.equal(previewDemoRestoreBlock(input,{}),null);
 }
});
