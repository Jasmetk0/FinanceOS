import test from "node:test";
import assert from "node:assert/strict";
import {normalizeHoldingViews,parseHoldingViews,upsertHoldingView,readHoldingViews,saveHoldingViews,MAX_VIEWS,viewKey} from "../lib/shared/holding-views.ts";
const v=(name,patch={})=>({name,query:"ETF",provider:"trading212",assetClass:"etf",performance:"unknown",sort:"pnl-desc",groupMode:"provider",display:"cards",...patch});
test("round-trip preserves filters including unavailable provider, not financial values or privacy flags",()=>{
 const input=v("Pohled",{provider:"removed",hidden:true,valueCzk:500});
 assert.deepEqual(parseHoldingViews(JSON.stringify([input])),[v("Pohled",{provider:"removed"})]);
});
test("invalid storage and enum values normalize",()=>{
 assert.deepEqual(parseHoldingViews("broken"),[]);
 assert.deepEqual(normalizeHoldingViews([null,{name:""},{name:"Test",sort:"bad",performance:"bad",groupMode:"bad",display:"bad"}]),[{name:"Test",query:"",provider:"all",assetClass:"all",performance:"all",sort:"value-desc",groupMode:"none",display:"table"}]);
});
test("names deduplicate case and canonical accents; explicit upsert replaces only matching name",()=>{
 const items=[v("Žluť"),v("Other")];
 assert.equal(viewKey(" Z\u030cluť "),viewKey("Žluť"));
 assert.equal(normalizeHoldingViews([...items,v("žluť")]).length,2);
 assert.deepEqual(upsertHoldingView(items,v("žluť",{query:"New"})),[v("žluť",{query:"New"}),items[1]]);
});
test("limit of 20 views; existing view remains editable",()=>{
 const items=Array.from({length:MAX_VIEWS},(_,i)=>v("View "+i));
 assert.equal(upsertHoldingView(items,v("extra")),items);
 assert.equal(upsertHoldingView(items,v("VIEW 0",{query:"new"}))[0].query,"new");
});
test("write failure preserves views in current session",t=>{
 const fake=new EventTarget();fake.localStorage={getItem:()=>null,setItem:()=>{throw Error("quota");}};
 globalThis.window=fake;t.after(()=>delete globalThis.window);
 saveHoldingViews([v("Test")]);assert.deepEqual(parseHoldingViews(readHoldingViews()),[v("Test")]);
 fake.localStorage.setItem=()=>{};saveHoldingViews([]);
});
