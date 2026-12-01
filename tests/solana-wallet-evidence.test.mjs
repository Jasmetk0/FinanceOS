import test from "node:test";
import assert from "node:assert/strict";
import {readSolanaWalletBalances,confirmedSolanaTransaction,solanaLamportDelta} from "../lib/shared/solana-wallet-evidence.ts";
const address="wallet",native={value:2e9},empty={value:[]};
const token=(id,mint,amount,owner=address)=>({pubkey:id,account:{data:{parsed:{info:{owner,mint,tokenAmount:{uiAmountString:amount}}}}}});
test("both token program payloads must be valid; exact mint aggregation and known zero",()=>{
 const a={value:[token("a","mint","1.5")]},b={value:[token("b","mint","2.5"),token("c","other","0")]};
 assert.deepEqual(readSolanaWalletBalances(native,a,b,address),{sol:2,tokens:[{mint:"mint",quantity:4}]});
 assert.deepEqual(readSolanaWalletBalances({value:0},empty,empty,address),{sol:0,tokens:[]});
 for(const bad of [null,{}, {value:null},{value:[token("a","mint","")]},{value:[token("a","mint","1","other")]}])assert.throws(()=>readSolanaWalletBalances(native,empty,bad,address));
 assert.throws(()=>readSolanaWalletBalances(native,a,a,address));
 assert.throws(()=>readSolanaWalletBalances({value:"0"},empty,empty,address));
});
test("failed or missing transaction metadata cannot prove a transfer; malformed native amounts cannot create a delta",()=>{
 assert.equal(confirmedSolanaTransaction({meta:{err:null}}),true);
 for(const x of [null,{}, {meta:{}},{meta:{err:{InstructionError:[0,"Custom"]}}}])assert.equal(confirmedSolanaTransaction(x),false);
 assert.equal(solanaLamportDelta(0,2e9),2e9);assert.equal(solanaLamportDelta(2e9,0),-2e9);
 for(const v of [null,undefined,"0",Infinity,-1,0.5])assert.equal(solanaLamportDelta(v,2e9),null);
});
