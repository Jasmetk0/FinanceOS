import test from "node:test";
import assert from "node:assert/strict";
import {fundingSignature,matchesWalletAddress,verifiedTransferMatches,candidateOutgoingBookValue} from "../lib/shared/wallet-transfer-evidence.ts";
const sig="A".repeat(88),other="B".repeat(88),date="2026-01-01T10:00:00Z";
const source={id:"s",occurredAt:date,currency:"SOL",amount:2,direction:"to_phantom",rawJson:JSON.stringify({financeOsFundingTxid:sig})};
const delta={signature:sig,occurredAt:date,symbol:"SOL",quantity:2};
test("exact funding signature is mandatory, even if quantity and time match",()=>{
 assert.equal(verifiedTransferMatches([source],[delta]).get("s"),delta);
 assert.equal(verifiedTransferMatches([{...source,rawJson:"{}"}],[delta]).size,0);
 assert.equal(verifiedTransferMatches([source],[{...delta,signature:other}]).size,0);
 assert.equal(verifiedTransferMatches([source],[{...delta,quantity:-2}]).size,0);
 assert.equal(verifiedTransferMatches([source],[{...delta,symbol:"USDC"}]).size,0);
 assert.equal(fundingSignature(JSON.stringify({financeOsFundingTxid:sig,financeOsDepositStatus:{txid:other}})),null);
});
test("duplicate source or candidate and previously reserved signatures cannot be auto-linked",()=>{
 assert.equal(verifiedTransferMatches([source,{...source,id:"s2"}],[delta]).size,0);
 assert.equal(verifiedTransferMatches([source],[delta,{...delta}]).size,0);
 assert.equal(verifiedTransferMatches([source],[delta],new Set([sig])).size,0);
 assert.equal(matchesWalletAddress("prefix"+sig,sig),false);
 assert.equal(matchesWalletAddress(" "+sig+" ",sig),true);
});
test("no incoming cost basis from an aggregate, outbound estimate needs known negative source",()=>{
 assert.equal(candidateOutgoingBookValue("in",1000,true),null);
 assert.equal(candidateOutgoingBookValue("out",-1000,true),1000);
 assert.equal(candidateOutgoingBookValue("out",-1000,false),null);
 for(const v of [0,1000,null,NaN,Infinity,"-1000"])assert.equal(candidateOutgoingBookValue("out",v,true),null);
});
