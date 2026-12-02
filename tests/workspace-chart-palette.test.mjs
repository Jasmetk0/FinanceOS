import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const css=source("app/globals.css");
const defaults=css.slice(css.indexOf(":root {"),css.indexOf("@theme inline"));
const chart=source("components/portfolio-history-chart.tsx");
const allocation=source("components/portfolio-allocation-chart.tsx");
test("chart and empty state tokens are declared and dark defaults stay unchanged",()=>{
 const colors={axis:"rgba(192,211,229,0.65)","axis-secondary":"rgba(237,247,242,0.52)",grid:"rgba(185,211,237,0.085)","grid-secondary":"rgba(255,255,255,0.065)","grid-minor":"rgba(255,255,255,0.025)",crosshair:"rgba(255,255,255,0.42)",zero:"rgba(255,255,255,0.3)",incomplete:"rgba(237,247,242,0.34)","plot-overlay":"rgba(255,255,255,0.008)",total:"#9cf3ce","total-marker":"#f6fbf8",contributions:"#f59e0b","series-default":"#69e3aa","ring-track":"rgba(174,195,216,.08)","ring-selection":"#f2f7fd"};
 for(const [name,value] of Object.entries(colors)){
   assert.ok(defaults.includes("--chart-"+name+": "+value+";"),name);
   assert.ok((chart+allocation).includes("var(--chart-"+name+")"),name);
 }
 assert.ok(source("components/ui.tsx").includes("bg-[var(--empty-state-background)]"));
});
function rgb(value){return value.match(/[a-f0-9]{2}/gi).map(x=>parseInt(x,16)/255);}
function luminance(channels){return channels.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function blend(fg,bg,alpha){return fg.map((x,i)=>x*alpha+bg[i]*(1-alpha));}
test("existing chart label colors meet 4.5:1 on the shared dark chart backgrounds",()=>{
 for(const background of ["#0c1624","#0a1422","#000000"]){
   const bg=rgb(background);
   assert.ok(contrast(blend([192/255,211/255,229/255],bg,.65),bg)>=4.5,background+" axis");
   assert.ok(contrast(blend([237/255,247/255,242/255],bg,.52),bg)>=4.5,background+" secondary axis");
 }
});
