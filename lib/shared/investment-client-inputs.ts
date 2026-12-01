// Narrow projections for the investments route's client boundary.
// Keep one common holdings array for all consumers, rather than producing
// multiple near-identical serialized collections. Account details remain
// server-side; allocation needs only provider and value.
export type InvestmentHoldingInput={
 id:string;assetId:string;symbol:string;name:string;assetClass:string;
 quantity:number;valueCzk:number;pnlCzk:number|null;accountName:string;provider:string;
};
export type InvestmentAllocationAccount={provider:string;valueCzk:number};
export function projectInvestmentHoldings(rows:readonly InvestmentHoldingInput[]):InvestmentHoldingInput[]{
 return rows.map(({id,assetId,symbol,name,assetClass,quantity,valueCzk,pnlCzk,accountName,provider})=>
   ({id,assetId,symbol,name,assetClass,quantity,valueCzk,pnlCzk,accountName,provider}));
}
export function projectInvestmentAllocationAccounts(rows:readonly InvestmentAllocationAccount[]):InvestmentAllocationAccount[]{
 return rows.map(({provider,valueCzk})=>({provider,valueCzk}));
}
