import test from "node:test";
import assert from "node:assert/strict";
import {validateAiBenchmarkResponse} from "../scripts/benchmark-ai-context.mjs";

const fixture=()=>({schema:"financeos-ai-context-v1",reportingCurrency:"CZK",portfolio:{summary:{netWorthCzk:100},accounts:[{}],holdings:[{}],snapshots:[{}]},recentTransactions:[{}],investmentJournal:[],providerCoverage:{phantom:{}},privacy:{apiSecretsIncluded:false,encryptedCredentialsIncluded:false}});
const check=x=>validateAiBenchmarkResponse(JSON.stringify(x),"application/json; charset=utf-8");
test("AI benchmark accepts legacy baseline and records only shape evidence",()=>{
 assert.deepEqual(check(fixture()),{schema:"financeos-ai-context-v1",accounts:1,holdings:1,snapshots:1,transactions:1,journal:0,providerDetails:true,cashFlowCategories:null,cashFlowSources:null,portfolioIdentifiersAliased:false});
});
test("AI benchmark requires v2 default privacy selection and rejects leaked sections",()=>{
 const data=fixture();
 data.schema="financeos-ai-context-v2";data.recentTransactions=[];data.providerCoverage=null;
 data.cashFlow={categories:[],sources:[]};
 data.privacy.portfolioIdentifiersAliased=true;
 data.portfolio.accounts=[{id:"account-1",name:"account-1"}];
 data.portfolio.holdings=[{id:"holding-1",assetId:"asset-1",accountId:"account-1",accountName:"account-1",valueCzk:100,quantity:1,symbol:"ETF"}];
 data.performance={accounts:[{id:"account-1",name:"account-1"}]};
 data.historicalMarketData={priceCoverage:[{assetId:"asset-1"}]};
 data.insights={largestHolding:{...data.portfolio.holdings[0],sharePct:100},dataWarnings:[{id:"flows-account-1"}]};
 data.privacy.selectedSections={transactions:false,journal:false,providerDetails:false,cashFlowLabels:false};
 const evidence=check(data);
 assert.equal(evidence.transactions,0);
 assert.equal(evidence.cashFlowCategories,0);
 assert.equal(evidence.cashFlowSources,0);
 assert.equal(evidence.portfolioIdentifiersAliased,true);
 assert.throws(()=>check({...data,recentTransactions:[{}]}));
 assert.throws(()=>check({...data,providerCoverage:{}}));
 assert.throws(()=>check({...data,cashFlow:{categories:[{}],sources:[]}}));
 assert.throws(()=>check({...data,portfolio:{...data.portfolio,holdings:[]}}));
 assert.throws(()=>check({...data,portfolio:{...data.portfolio,accounts:[{id:"private-account",name:"Private"}]}}));
 assert.throws(()=>check({...data,portfolio:{...data.portfolio,holdings:[{...data.portfolio.holdings[0],accountName:"Private"}]}}));
 assert.throws(()=>check({...data,insights:{...data.insights,largestHolding:{...data.insights.largestHolding,assetId:"asset-2"}}}));
 assert.throws(()=>check({...data,insights:{...data.insights,dataWarnings:[{id:"flows-private-account"}]}}));
 assert.throws(()=>check({...data,performance:{accounts:[{id:"account-1",name:"Private"}]}}));
 assert.throws(()=>validateAiBenchmarkResponse(JSON.stringify(data),"text/html"));
});
