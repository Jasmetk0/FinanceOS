import test from "node:test";
import assert from "node:assert/strict";
import {readModelInventory} from "../lib/server/ai-model-inventory.ts";
import {parseModelInventory,MODEL_INVENTORY_SCHEMA} from "../lib/shared/ai-model-inventory.ts";
const row={name:"local:1",digest:"a".repeat(64),size:123456,details:{private:"PRIVATE_INPUT"}};
test("manual inventory uses fixed loopback GET and projects only allowed metadata",async()=>{
 const actual=await readModelInventory(async(url,init)=>{
   assert.equal(url,"http://127.0.0.1:11434/api/tags");assert.equal(init.method,"GET");assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");assert.equal(init.body,undefined);
   return Response.json({models:[row,{...row,name:"cloud:1"},{...row,name:"a:1"}]});
 });
 assert.deepEqual(actual,{schema:MODEL_INVENTORY_SCHEMA,models:[{name:"a:1",digest:row.digest,sizeBytes:row.size},{name:"local:1",digest:row.digest,sizeBytes:row.size}],excludedCount:1});
 assert.deepEqual(parseModelInventory(actual),actual);
 assert.ok(!JSON.stringify(actual).includes("PRIVATE_INPUT"));
});
test("malformed, duplicate, oversized and failed upstream responses fail closed",async()=>{
 for(const data of [{models:[row,row]},{models:[{...row,size:-1}]},{models:[{...row,digest:"x"}]},{models:Array(129).fill(row)},{models:"bad"},null]){
   await assert.rejects(readModelInventory(async()=>Response.json(data)));
 }
 await assert.rejects(readModelInventory(async()=>new Response("x".repeat(262145))));
 await assert.rejects(readModelInventory(async()=>new Response("PRIVATE_ERROR",{status:500})));
});
test("client boundary distinguishes empty inventory from invalid metadata",()=>{
 const empty={schema:MODEL_INVENTORY_SCHEMA,models:[],excludedCount:0};
 assert.deepEqual(parseModelInventory(empty),empty);
 for(const raw of [{...empty,excludedCount:-1},{...empty,extra:true},{...empty,models:[{name:"remote:1",digest:row.digest,sizeBytes:1}]},{...empty,models:[{name:row.name,digest:row.digest,sizeBytes:1,private:true}]}])
   assert.equal(parseModelInventory(raw),null);
});
