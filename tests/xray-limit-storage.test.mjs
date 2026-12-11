import test from "node:test";
import assert from "node:assert/strict";
import * as lookthrough from "../lib/xray/lookthrough-limits.ts";
import * as sector from "../lib/xray/sector-limits.ts";
import * as location from "../lib/xray/location-limits.ts";

const cases=[
 {name:"Lookthrough",module:lookthrough,key:"financeos.xray.isin-limits.v1",
  value:{key:"stock|isin:US5949181045",label:"Microsoft",maxWeightPct:10}},
 {name:"Sector",module:sector,key:"financeos.xray.sector-limits.v1",
  value:{sector:"Energy",label:"Energy",maxWeightPct:10}},
 {name:"Location",module:location,key:"financeos.xray.location-limits.v1",
  value:{location:"United States",label:"United States",maxWeightPct:10}},
];
function browser(t){
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,"window");
 const values=new Map();
 let failRead=false,failWrite=false;
 const target=new EventTarget();
 target.localStorage={
  getItem(key){if(failRead)throw Error("Read denied");return values.get(key)??null;},
  setItem(key,value){if(failWrite)throw Error("Quota exceeded");values.set(key,value);},
 };
 Object.defineProperty(globalThis,"window",{configurable:true,value:target});
 t.after(()=>{if(descriptor)Object.defineProperty(globalThis,"window",descriptor);else delete globalThis.window;});
 return {values,target,denyRead(value){failRead=value;},denyWrite(value){failWrite=value;}};
}
for(const {name,module,key,value} of cases){
 const parse=module["parse"+name+"Limits"],read=module["read"+name+"Limits"];
 const save=module["save"+name+"Limits"],restore=module["restore"+name+"Limits"];
 const retry=module["retry"+name+"Limits"],subscribe=module["subscribe"+name+"Limits"];
 test(name+": malformed or lossy records remain untouched by ordinary saves",t=>{
  const {values}=browser(t);
  for(const raw of ["{damaged",JSON.stringify({records:[value]}),"[null]",
    JSON.stringify([value,{...value,maxWeightPct:150}]),JSON.stringify([value,value])]){
   values.set(key,raw);
   assert.equal(read(),raw);
   assert.throws(()=>parse(raw),/nelze bezpečně načíst/);
   assert.throws(()=>save([value],raw),/nelze bezpečně načíst/);
   assert.equal(values.get(key),raw);
  }
  values.delete(key);
  assert.deepEqual(parse(read()),[]);
  save([value],"[]");
  assert.deepEqual(parse(read()),[value]);
 });
 test(name+": storage denial or quota failure never pretends that rules were saved",t=>{
  const browserState=browser(t),raw=JSON.stringify([value]);
  browserState.values.set(key,raw);
  browserState.denyRead(true);
  assert.throws(()=>parse(read()),/není dostupné/);
  assert.throws(()=>save([]),/není dostupné/);
  assert.equal(browserState.values.get(key),raw);
  browserState.denyRead(false);browserState.denyWrite(true);
  assert.throws(()=>save([],raw),/nepodařilo uložit/);
  assert.equal(read(),raw);
  browserState.denyWrite(false);
  save([],raw);
  assert.equal(read(),"[]");
 });
 test(name+": stale editors cannot discard changes and deliberate backup recovery checks its source",t=>{
  const {values,target}=browser(t),raw=JSON.stringify([value]);
  values.set(key,raw);
  const updated=JSON.stringify([{...value,maxWeightPct:20}]);
  values.set(key,updated);
  assert.throws(()=>save([],raw),/mezitím změnily/);
  assert.equal(read(),updated);
  values.set(key,"{damaged");
  assert.throws(()=>restore(raw,[value]),/mezitím změnily/);
  assert.equal(read(),"{damaged");
  restore("{damaged",[value]);
  assert.deepEqual(parse(read()),[value]);
  let updates=0;
  const detach=subscribe(()=>updates++);
  retry();
  const event=new Event("storage");
  Object.defineProperty(event,"key",{value:key});
  target.dispatchEvent(event);
  assert.equal(updates,2);
  detach();retry();
  assert.equal(updates,2);
 });
}
