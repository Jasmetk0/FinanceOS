import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {PRIVACY_BOOTSTRAP,PRIVACY_ATTRIBUTE,PRIVACY_KEY,normalizePrivacy,serverPrivacy} from "../lib/shared/workspace-privacy.ts";
test("privacy is opt-in and persisted only with the explicit on value",()=>{
 assert.equal(serverPrivacy(),false);
 for(const value of [null,undefined,true,"true","off","ON","bad"])assert.equal(normalizePrivacy(value),false);
 assert.equal(normalizePrivacy("on"),true);
});
test("pre-hydration bootstrap restores curtain from the same key and tolerates blocked storage",()=>{
 for(const value of ["on","off",null]){
   const attrs=new Map();
   runInNewContext(PRIVACY_BOOTSTRAP,{document:{documentElement:{setAttribute:(k,v)=>attrs.set(k,v)}},localStorage:{getItem:key=>{assert.equal(key,PRIVACY_KEY);return value;}}});
   assert.equal(attrs.get(PRIVACY_ATTRIBUTE),value==="on"?"on":"off");
 }
 assert.doesNotThrow(()=>runInNewContext(PRIVACY_BOOTSTRAP,{localStorage:{getItem(){throw Error("blocked");}}}));
});
