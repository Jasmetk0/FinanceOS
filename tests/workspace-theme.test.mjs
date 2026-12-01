import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {THEME_BOOTSTRAP,THEME_KEY,THEME_ATTRIBUTE,normalizeTheme,serverTheme,WORKSPACE_THEMES} from "../lib/shared/workspace-theme.ts";
import {PRIVACY_KEY} from "../lib/shared/workspace-privacy.ts";
import {MASK_KEY} from "../lib/shared/workspace-mask.ts";
test("theme preferences are independent and unknown values retain Studio",()=>{
 assert.deepEqual(WORKSPACE_THEMES,["studio","oled"]);
 assert.equal(serverTheme(),"studio");
 assert.equal(new Set([THEME_KEY,PRIVACY_KEY,MASK_KEY]).size,3);
 for(const value of [null,undefined,"","OLED","light","unknown",true])assert.equal(normalizeTheme(value),"studio");
 assert.equal(normalizeTheme("oled"),"oled");
});
test("head bootstrap restores theme before hydration and handles unavailable storage",()=>{
 for(const value of ["oled","studio",null,"other"]){
   const attrs=new Map();
   runInNewContext(THEME_BOOTSTRAP,{document:{documentElement:{setAttribute:(k,v)=>attrs.set(k,v)}},localStorage:{getItem:key=>{assert.equal(key,THEME_KEY);return value;}}});
   assert.equal(attrs.get(THEME_ATTRIBUTE),normalizeTheme(value));
 }
 assert.doesNotThrow(()=>runInNewContext(THEME_BOOTSTRAP,{localStorage:{getItem(){throw Error("blocked");}}}));
});
