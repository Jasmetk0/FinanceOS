import test from "node:test";
import assert from "node:assert/strict";
import {assertTrading212AccountSummary} from "../lib/shared/trading212-account-guard.mjs";
const summary=()=>({
 id:"fixture-account",currency:"CZK",totalValue:2500,
 cash:{availableToTrade:1500,inPies:0,reservedForOrders:0},
 investments:{currentValue:1000,realizedProfitLoss:-20,unrealizedProfitLoss:0},
});
test("complete account summary preserves original source evidence and signed cash and PnL",()=>{
 const value=summary();
 assert.equal(assertTrading212AccountSummary(value),value);
 assert.equal(assertTrading212AccountSummary({...value,cash:{...value.cash,availableToTrade:-10}}).cash.availableToTrade,-10);
 const zero={...value,totalValue:0,cash:{availableToTrade:0,inPies:0,reservedForOrders:0},investments:{currentValue:0,realizedProfitLoss:0,unrealizedProfitLoss:0}};
 assert.equal(assertTrading212AccountSummary(zero),zero);
});
test("incomplete or mistyped snapshots never become zero-valued replacement accounts",()=>{
 for(const bad of [null,undefined,[],{},true,{id:"fixture-account",currency:"CZK",cash:{},investments:{}}])
   assert.throws(()=>assertTrading212AccountSummary(bad),/neplatný souhrn účtu/);
 for(const path of ["totalValue","cash.availableToTrade","cash.inPies","cash.reservedForOrders","investments.currentValue","investments.realizedProfitLoss","investments.unrealizedProfitLoss"]){
   for(const value of [undefined,null,"",false,NaN,Infinity,"missing"]){
     const payload=summary(),parts=path.split("."),target=parts.length===2?payload[parts[0]]:payload;
     target[parts.at(-1)]=value;
     assert.throws(()=>assertTrading212AccountSummary(payload),/neplatný souhrn účtu/,path+"="+String(value));
   }
 }
});
test("account identity, currency and aggregate arithmetic must be usable",()=>{
 for(const id of [null,undefined,"","  ",{},-1,NaN,Number.MAX_SAFE_INTEGER+1])
   assert.throws(()=>assertTrading212AccountSummary({...summary(),id}));
 for(const currency of [null,undefined,"","USDD",12,[]])
   assert.throws(()=>assertTrading212AccountSummary({...summary(),currency}));
 assert.throws(()=>assertTrading212AccountSummary({...summary(),investments:{...summary().investments,currentValue:-1}}));
 assert.throws(()=>assertTrading212AccountSummary({...summary(),cash:{availableToTrade:Number.MAX_VALUE,inPies:Number.MAX_VALUE,reservedForOrders:0}}));
});
