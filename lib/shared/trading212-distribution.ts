// Source classification, not a legal or tax interpretation.
// https://docs.trading212.com/api/historical-events/dividends
const ordinary=new Set(["ORDINARY","DIVIDEND","DIVIDENDS_PAID_BY_US_CORPORATIONS","DIVIDENDS_PAID_BY_FOREIGN_CORPORATIONS"]);
const interest=new Set(["INTEREST","INTEREST_PAID_BY_US_OBLIGORS","INTEREST_PAID_BY_FOREIGN_CORPORATIONS"]);
export function classifyTrading212Distribution(type:unknown):{kind:"dividend"|"interest"|"adjustment";category:string|null;flowScope:"not_applicable"|"unclassified"}{
 if(typeof type==="string"&&ordinary.has(type))return {kind:"dividend",category:null,flowScope:"not_applicable"};
 if(typeof type==="string"&&interest.has(type))return {kind:"interest",category:"trading212_distribution_interest",flowScope:"not_applicable"};
 return {kind:"adjustment",category:"trading212_distribution_review",flowScope:"unclassified"};
}
