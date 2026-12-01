import assert from "node:assert/strict";

/** Baseline v1 and candidate v2 have intentionally different privacy contracts.
 * Validate the common analytical structure, not equality of unlike payloads. */
export function validateAiBenchmarkResponse(body, contentType) {
  assert.match(contentType??"", /^application\/json\b/i);
  const data=JSON.parse(body);
  assert.ok(["financeos-ai-context-v1","financeos-ai-context-v2"].includes(data.schema));
  assert.equal(data.reportingCurrency,"CZK");
  assert.ok(Number.isFinite(data.portfolio?.summary?.netWorthCzk));
  for(const rows of [data.portfolio?.accounts,data.portfolio?.holdings,data.portfolio?.snapshots,data.recentTransactions,data.investmentJournal])
    assert.ok(Array.isArray(rows));
  assert.ok(data.portfolio.accounts.length>0 && data.portfolio.holdings.length>0 && data.portfolio.snapshots.length>0);
  assert.equal(data.privacy?.apiSecretsIncluded,false);
  assert.equal(data.privacy?.encryptedCredentialsIncluded,false);
  if(data.schema==="financeos-ai-context-v2"){
    assert.deepEqual(data.privacy.selectedSections,{transactions:false,journal:false,providerDetails:false,cashFlowLabels:false});
    assert.equal(data.recentTransactions.length,0);
    assert.equal(data.investmentJournal.length,0);
    assert.equal(data.providerCoverage,null);
    assert.deepEqual(data.cashFlow?.categories,[]);
    assert.deepEqual(data.cashFlow?.sources,[]);
    assert.equal(data.privacy.portfolioIdentifiersAliased,true);
    validatePortfolioAliases(data);
  }
  return {schema:data.schema,accounts:data.portfolio.accounts.length,holdings:data.portfolio.holdings.length,snapshots:data.portfolio.snapshots.length,transactions:data.recentTransactions.length,journal:data.investmentJournal.length,providerDetails:data.providerCoverage!=null,cashFlowCategories:Array.isArray(data.cashFlow?.categories)?data.cashFlow.categories.length:null,cashFlowSources:Array.isArray(data.cashFlow?.sources)?data.cashFlow.sources.length:null,portfolioIdentifiersAliased:data.privacy?.portfolioIdentifiersAliased===true};
}

/** Check actual aliases and shared row identity without requiring account
 * inventory equality: dashboard may omit zero-value manual accounts. */
export function validatePortfolioAliases(data){
 const account=/^account-[1-9]\d*$/,asset=/^asset-[1-9]\d*$/,holding=/^holding-[1-9]\d*$/;
 function unique(rows,key){
   const values=rows.map(row=>row[key]);
   assert.equal(new Set(values).size,values.length,"Duplicate alias: "+key);
 }
 const portfolio=data.portfolio;
 assert.ok(Array.isArray(data.performance?.accounts));
 assert.ok(Array.isArray(data.historicalMarketData?.priceCoverage));
 for(const rows of [portfolio.accounts,data.performance.accounts]){
   unique(rows,"id");
   for(const row of rows){assert.match(row.id,account);assert.equal(row.name,row.id);}
 }
 unique(portfolio.holdings,"id");
 for(const row of portfolio.holdings){
   assert.match(row.id,holding);assert.match(row.assetId,asset);
   assert.match(row.accountId,account);assert.equal(row.accountName,row.accountId);
 }
 for(const row of data.historicalMarketData.priceCoverage)assert.match(row.assetId,asset);
 const largest=data.insights?.largestHolding;
 if(largest!==null){
   assert.ok(largest,"Missing largest holding field");
   const row=portfolio.holdings.find(h=>h.id===largest.id);
   assert.ok(row,"Largest holding must refer to an exported position");
   for(const field of ["assetId","accountId","accountName","valueCzk","quantity","symbol"])assert.equal(largest[field],row[field],field);
 }
 assert.ok(Array.isArray(data.insights?.dataWarnings));
 for(const row of data.insights.dataWarnings){
   if(row.id.startsWith("flows-"))assert.match(row.id,/^flows-account-[1-9]\d*$/);
   if(row.id.startsWith("reconciliation-"))assert.match(row.id,/^reconciliation-account-[1-9]\d*$/);
 }
}
