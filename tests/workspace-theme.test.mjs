import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {THEME_BOOTSTRAP,THEME_KEY,THEME_ATTRIBUTE,normalizeTheme,serverTheme,WORKSPACE_THEMES} from "../lib/shared/workspace-theme.ts";
import {PRIVACY_KEY} from "../lib/shared/workspace-privacy.ts";
import {MASK_KEY} from "../lib/shared/workspace-mask.ts";
test("theme preferences are independent and unknown values retain Studio",()=>{
 assert.deepEqual(WORKSPACE_THEMES,["studio","oled","light-preview"]);
 assert.equal(serverTheme(),"studio");
 assert.equal(new Set([THEME_KEY,PRIVACY_KEY,MASK_KEY]).size,3);
 for(const value of [null,undefined,"","OLED","light","unknown",true])assert.equal(normalizeTheme(value),"studio");
 assert.equal(normalizeTheme("oled"),"oled");
 assert.equal(normalizeTheme("light-preview"),"light-preview");
});
test("head bootstrap restores theme before hydration and handles unavailable storage",()=>{
 for(const value of ["oled","studio","light-preview",null,"other"]){
   const attrs=new Map();
   runInNewContext(THEME_BOOTSTRAP,{document:{documentElement:{setAttribute:(k,v)=>attrs.set(k,v)}},localStorage:{getItem:key=>{assert.equal(key,THEME_KEY);return value;}}});
   assert.equal(attrs.get(THEME_ATTRIBUTE),normalizeTheme(value));
 }
 assert.doesNotThrow(()=>runInNewContext(THEME_BOOTSTRAP,{localStorage:{getItem(){throw Error("blocked");}}}));
});

test("preview text colors meet 4.5:1 on its actual base and featured surfaces",()=>{
 const luminance=hex=>hex.match(/[0-9a-f]{2}/gi).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 for(const text of ["#172335","#475569","#08734f","#b42335","#8a4c00","#245ca5"])
   for(const bg of ["#f3f6fa","#ffffff","#e8f5ef","#e7edf4"])assert.ok(contrast(text,bg)>=4.5,text+" on "+bg);
 assert.ok(contrast("#ffffff","#08734f")>=4.5);
 assert.ok(contrast("#f3f6fa","#065c3f")>=4.5);
});
