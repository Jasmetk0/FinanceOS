import test from "node:test";
import assert from "node:assert/strict";
import {isPreviewMode,previewProviderBlock} from "../lib/server/preview-policy.ts";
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
