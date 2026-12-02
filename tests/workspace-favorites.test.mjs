import test from "node:test";
import assert from "node:assert/strict";
import {normalizeFavorites,parseFavorites,toggleFavorite,MAX_FAVORITES,serverFavorites,readFavorites,moveFavorite,favoriteShortcutIndex} from "../lib/shared/workspace-favorites.ts";
const allowed=["/","/accounts","/investments","/history","/performance","/settings","/simulator","/plan","/reports"];
test("favorites allow only exact static navigation paths and deduplicate in insertion order",()=>{
 assert.deepEqual(normalizeFavorites(["/history","/investments","/history","/investments/BTC","/investments?asset=secret","https://evil.example","//evil.example",null,{}],allowed),["/history","/investments"]);
 for(const raw of ["null","{}","invalid","42"])assert.deepEqual(parseFavorites(raw,allowed),[]);
 assert.deepEqual(parseFavorites('["/history","/accounts"]',allowed),["/history","/accounts"]);
 assert.equal(serverFavorites(),"[]");assert.equal(readFavorites(),"[]");
});
test("favorite limit is enforced, removal still works at capacity",()=>{
 const initial=normalizeFavorites(allowed,allowed);
 assert.equal(initial.length,MAX_FAVORITES);
 assert.deepEqual(toggleFavorite(initial,"/reports",allowed),initial);
 assert.deepEqual(toggleFavorite(initial,"/accounts",allowed),initial.filter(x=>x!=="/accounts"));
 assert.deepEqual(toggleFavorite(["/history"],"/",allowed),["/history","/"]);
 assert.deepEqual(toggleFavorite(["/history"],"/history",allowed),[]);
 assert.deepEqual(toggleFavorite(["/history"],"/accounts/secret",allowed),["/history"]);
});

test("move favorite preserves other slots and ignores invalid moves",()=>{
 const items=["/history","/investments","/simulator"];
 assert.deepEqual(moveFavorite(items,"/investments",-1,allowed),["/investments","/history","/simulator"]);
 assert.deepEqual(moveFavorite(items,"/history",-1,allowed),items);
 assert.deepEqual(moveFavorite(items,"/simulator",1,allowed),items);
 assert.deepEqual(moveFavorite(items,"/accounts",1,allowed),items);
 assert.deepEqual(items,["/history","/investments","/simulator"]);
});
test("only deliberate Alt+Shift physical top-row 1–8 selects a favorite",()=>{
 const e={code:"Digit1",altKey:true,shiftKey:true,ctrlKey:false,metaKey:false,repeat:false,isComposing:false,defaultPrevented:false};
 for(let i=1;i<=8;i++)assert.equal(favoriteShortcutIndex({...e,code:"Digit"+i}),i-1);
 for(const override of [{code:"Digit9"},{code:"Numpad1"},{shiftKey:false},{altKey:false},{ctrlKey:true},{metaKey:true},{repeat:true},{isComposing:true},{defaultPrevented:true}])assert.equal(favoriteShortcutIndex({...e,...override}),null);
});
