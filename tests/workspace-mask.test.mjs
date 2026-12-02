import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {MASK_BOOTSTRAP,MASK_KEY,MASK_ATTRIBUTE,normalizeMask,serverMask} from "../lib/shared/workspace-mask.ts";
import {PRIVACY_KEY} from "../lib/shared/workspace-privacy.ts";
test("mask preference is explicit and independent of the full curtain",()=>{
 assert.notEqual(MASK_KEY,PRIVACY_KEY);
 assert.equal(serverMask(),false);
 for(const value of [null,undefined,true,"true","off","ON","bad"])assert.equal(normalizeMask(value),false);
 assert.equal(normalizeMask("on"),true);
});
test("mask bootstrap uses same persisted key and tolerates blocked storage",()=>{
 for(const value of ["on","off",null]){
   const attrs=new Map();
   runInNewContext(MASK_BOOTSTRAP,{document:{documentElement:{setAttribute:(k,v)=>attrs.set(k,v)}},localStorage:{getItem:key=>{assert.equal(key,MASK_KEY);return value;}}});
   assert.equal(attrs.get(MASK_ATTRIBUTE),value==="on"?"on":"off");
 }
 assert.doesNotThrow(()=>runInNewContext(MASK_BOOTSTRAP,{localStorage:{getItem(){throw Error("blocked");}}}));
});
