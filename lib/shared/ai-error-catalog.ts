export const ERROR_CATEGORIES=["incorrect-number","unsupported-claim","missing-uncertainty","scope-confusion","incorrect-interpretation","incomplete-answer","other-semantic","transport"] as const;
export type ErrorCategory=typeof ERROR_CATEGORIES[number];
export type ErrorNote={caseId:string;category:ErrorCategory;explanation:string;correctedSummary:string|null;confirmed:boolean};
export const ERROR_CATALOG_SCHEMA="financeos-benchmark-diagnostics-v1";
export const MAX_ERROR_CATALOG_BYTES=768*1024;
export const isFailedVerdict=(v:string)=>v==="fail"||v==="critical-failure"||v==="technical-failure";
