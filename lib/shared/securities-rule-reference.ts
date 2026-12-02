import {validCalendarDate} from "./time-machine.ts";
export type SecuritiesRuleReference={
 year:number;holdingYears:number;annualProceedsLimitCzk:number;timeTestCapCzk:number|null;lawUrl:string;explanationUrl:string;
};
const explanationUrl="https://financnisprava.gov.cz/cs/financni-sprava/media-a-verejnost/tiskove-zpravy-gfr/tiskove-zpravy-2026/danove-novinky-pro-rok-2026";
/** Reviewed reference snapshots, not a tax determination. Never extrapolate. */
export function securitiesRuleReference(year:number):SecuritiesRuleReference|null{
 if(year!==2025&&year!==2026)return null;
 return {year,holdingYears:3,annualProceedsLimitCzk:100000,timeTestCapCzk:year===2025?40000000:null,
 lawUrl:year===2025?"https://e-sbirka.gov.cz/sb/1992/586/2025-10-01":"https://e-sbirka.gov.cz/sb/1992/586?odkazId=26742645",explanationUrl};
}
export type AnniversaryPosition="before"|"boundary"|"after"|"unknown";
export function compareRecordedAnniversary(buy:string,sell:string,year:number):AnniversaryPosition{
 const rule=securitiesRuleReference(year);
 if(!rule||!validCalendarDate(buy)||!validCalendarDate(sell)||buy>sell||Number(sell.slice(0,4))!==year)return "unknown";
 const targetYear=String(Number(buy.slice(0,4))+rule.holdingYears).padStart(4,"0");
 const anniversary=targetYear+buy.slice(4);
 // The February 29 boundary is deliberately not legally interpreted.
 if(!validCalendarDate(anniversary)){
   if(buy.slice(5)!=="02-29")return "unknown";
   if(sell<targetYear+"-02-28")return "before";
   if(sell>targetYear+"-03-01")return "after";
   return "boundary";
 }
 return sell===anniversary?"boundary":sell<anniversary?"before":"after";
}
