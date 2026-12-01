import test from "node:test";
import assert from "node:assert/strict";
import {validateAiBenchmarkResponse} from "../scripts/benchmark-ai-context.mjs";

const fixture=()=>({schema:"financeos-ai-context-v1",reportingCurrency:"CZK",portfolio:{summary:{netWorthCzk:100},accounts:[{}],holdings:[{}],snapshots:[{}]},recentTransactions:[{}],investmentJournal:[],providerCoverage:{phantom:{}},privacy:{apiSecretsIncluded:false,encryptedCredentialsIncluded:false}});
const check=x=>validateAiBenchmarkResponse(JSON.stringify(x),"application/json; charset=utf-8");
test("AI benchmark accepts legacy baseline and records only shape evidence",()=>{
 assert.deepEqual(check(fixture()),{schema:"financeos-ai-context-v1",accounts:1,holdings:1,snapshots:1,transactions:1,journal:0,providerDetails:true});
});
test("AI benchmark requires v2 default privacy selection and rejects leaked sections",()=>{
 const data=fixture();
 data.schema="financeos-ai-context-v2";data.recentTransactions=[];data.providerCoverage=null;
 data.cashFlow={categories:[],sources:[]};
 data.privacy.selectedSections={transactions:false,journal:false,providerDetails:false,cashFlowLabels:false};
 assert.equal(check(data).transactions,0);
 assert.throws(()=>check({...data,recentTransactions:[{}]}));
 assert.throws(()=>check({...data,providerCoverage:{}}));
 assert.throws(()=>check({...data,cashFlow:{categories:[{}],sources:[]}}));
 assert.throws(()=>check({...data,portfolio:{...data.portfolio,holdings:[]}}));
 assert.throws(()=>validateAiBenchmarkResponse(JSON.stringify(data),"text/html"));
});
