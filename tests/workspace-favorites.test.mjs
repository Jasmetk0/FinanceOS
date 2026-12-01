import test from "node:test";
import assert from "node:assert/strict";
import {normalizeFavorites,parseFavorites,toggleFavorite,MAX_FAVORITES,serverFavorites,readFavorites} from "../lib/shared/workspace-favorites.ts";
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
