/** Scope is available monthly summaries, not contiguous calendar coverage.
 * Only these exact values are supported; no arbitrary query or prompt. */
export const LOCAL_ANALYSIS_PERIODS=[3,6,12] as const;
export type LocalAnalysisPeriod=typeof LOCAL_ANALYSIS_PERIODS[number];
export function parseLocalAnalysisPeriod(url:string):LocalAnalysisPeriod|null{
 const params=new URL(url).searchParams;
 if([...params.keys()].some(k=>k!=="months"))return null;
 const months=params.getAll("months");
 if(months.length===0)return 3;
 if(months.length!==1)return null;
 return months[0]==="3"?3:months[0]==="6"?6:months[0]==="12"?12:null;
}
