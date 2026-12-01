import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {defaultAiContextOptions,parseAiContextOptions,projectAiTransaction} from "../lib/shared/ai-context-options.ts";

test("AI export opt-ins are explicit, independent and default off",()=>{
 assert.deepEqual(parseAiContextOptions(new URLSearchParams()),{transactions:false,journal:false,providerDetails:false,cashFlowLabels:false});
 assert.deepEqual(parseAiContextOptions(new URLSearchParams("transactions=1&providerDetails=1")),{transactions:true,journal:false,providerDetails:true,cashFlowLabels:false});
 assert.deepEqual(parseAiContextOptions(new URLSearchParams("journal=1&transactions=0")),{transactions:false,journal:true,providerDetails:false,cashFlowLabels:false});
 assert.equal(defaultAiContextOptions.journal,false);
 assert.deepEqual(parseAiContextOptions(new URLSearchParams("cashFlowLabels=1")),{transactions:false,journal:false,providerDetails:false,cashFlowLabels:true});
 for(const query of ["journal=true","journal=","journal=1&journal=0","providerDetails=2","cashFlowLabels=1&cashFlowLabels=0","cashFlowLabels=true"])assert.throws(()=>parseAiContextOptions(new URLSearchParams(query)));
});
test("transaction projection is allowlisted and preserves unknown financial values",()=>{
 const row={provider:"kraken",kind:"transfer",occurredAt:"2026-01-01",currency:"SOL",amount:2,amountCzk:null,quantity:2,price:null,fee:null,flowScope:"unclassified",transferValueCzk:null,symbol:"SOL",id:"SECRET",externalId:"SECRET",note:"SECRET",accountName:"SECRET",assetName:"SECRET",category:"SECRET",sourceLabel:"SECRET",raw_json:"SECRET"};
 const projected=projectAiTransaction(row);
 assert.ok(!JSON.stringify(projected).includes("SECRET"));
 assert.deepEqual(projected,{provider:"kraken",kind:"transfer",occurredAt:"2026-01-01",currency:"SOL",amount:2,amountCzk:null,quantity:2,price:null,fee:null,flowScope:"unclassified",transferValueCzk:null,symbol:"SOL"});
});

test("cash-flow label export skips label query work while preserving aggregate computation",()=>{
 const analytics=readFileSync(new URL("../lib/server/analytics.ts",import.meta.url),"utf8");
 const start=analytics.indexOf("export function getCashFlowData(");
 const end=analytics.indexOf("function calculateAccountPerformanceRows",start);
 assert.ok(start>=0&&end>start);
 const cashFlow=analytics.slice(start,end);
 assert.match(cashFlow,/const categoryRows = options\.includeLabels === false \? \[\] : db/);
 assert.match(cashFlow,/const sourceRows = options\.includeLabels === false \? \[\] : db/);
 assert.match(cashFlow,/const allMonths = \[\.\.\.byMonth\.values\(\)\]/);
 const ai=readFileSync(new URL("../lib/server/ai-context.ts",import.meta.url),"utf8");
 assert.match(ai,/getCashFlowData\(24, \{ includeLabels: options\.cashFlowLabels \}\)/);
});
