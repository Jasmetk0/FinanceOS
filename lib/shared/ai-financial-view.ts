import type {LocalFinding} from "./local-analysis.ts";
export const FINANCIAL_VIEW_SCHEMA="financeos-financial-view-v1" as const;
export const FINANCIAL_VIEW_ROWS={
 budget:[["income","Příjmy včetně darů, úroků a cashbacku","budget-totals","CZK"],["expenses","Čisté výdaje po refundacích","budget-totals","CZK"],["net","Čisté cash flow","budget-totals","CZK"],["rate","Míra úspor","budget-totals","percent"]],
 portfolio:[["value","Evidovaná hodnota investic","portfolio-capital","CZK"],["deposits","Vklady","portfolio-capital","CZK"],["withdrawals","Výběry","portfolio-capital","CZK"],["net","Čisté vklady","portfolio-capital","CZK"],["rewards","Externí odměny","portfolio-capital","CZK"],["capital","Kapitál pro výkonnost","portfolio-capital","CZK"],["profit","Odhad zisku / ztráty","portfolio-return","CZK"],["rate","Jednoduchá výnosnost","portfolio-return","percent"]],
 income:[["div-current","Dividendy letos YTD","income-dividends","CZK"],["div-previous","Dividendy loni YTD","income-dividends","CZK"],["interest-current","Úroky letos YTD","income-interest","CZK"],["interest-previous","Úroky loni YTD","income-interest","CZK"],["tax-current","Srážková daň letos YTD","income-withholding","CZK"],["tax-previous","Srážková daň loni YTD","income-withholding","CZK"]]
} as const;
export type FinancialViewTopic=keyof typeof FINANCIAL_VIEW_ROWS;
export type FinancialValues=Record<string,number|null>;
export type FinancialView={schema:typeof FINANCIAL_VIEW_SCHEMA;topic:FinancialViewTopic;values:FinancialValues};
export const isFinancialViewTopic=(v:unknown):v is FinancialViewTopic=>v==="budget"||v==="portfolio"||v==="income";
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const safe=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER/100;
export function buildFinancialView(topic:FinancialViewTopic,values:FinancialValues,evidence:readonly LocalFinding[]):FinancialView{
 const normalized:FinancialValues={};
 for(const [key,,id] of FINANCIAL_VIEW_ROWS[topic]){
   const finding=evidence.find(e=>e.id===id);
   normalized[key]=finding&&finding.status!=="unavailable"&&safe(values[key])?values[key]:null;
 }
 return {schema:FINANCIAL_VIEW_SCHEMA,topic,values:normalized};
}
/** A bounded presentation snapshot from the same server read as the findings.
 * Shape and availability checks, not independent authentication of ledger data. */
export function parseFinancialView(raw:unknown,topic:unknown,evidence:readonly LocalFinding[]):FinancialView|null{
 if(!isFinancialViewTopic(topic)||!object(raw)||Object.keys(raw).length!==3||raw.schema!==FINANCIAL_VIEW_SCHEMA||raw.topic!==topic||!object(raw.values))return null;
 const values:FinancialValues={};
 if(Object.keys(raw.values).length!==FINANCIAL_VIEW_ROWS[topic].length)return null;
 for(const [key,,id] of FINANCIAL_VIEW_ROWS[topic]){
   const value=raw.values[key],finding=evidence.find(e=>e.id===id);
   if(!finding||(value!==null&&(!safe(value)||finding.status==="unavailable")))return null;
   values[key]=value;
 }
 return {schema:FINANCIAL_VIEW_SCHEMA,topic,values};
}
