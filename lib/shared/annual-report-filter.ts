/** The full export remains the default. Reject ambiguous/invalid filters
 * rather than silently exporting a wider set of financial records. */
export function parseAnnualReportFilter(params:URLSearchParams){
 for(const key of params.keys())if(key!=="year"&&key!=="provider")return null;
 if(params.getAll("year").length>1||params.getAll("provider").length>1)return null;
 const year=params.get("year"),provider=params.get("provider");
 if(year!==null&&year!=="all"&&(!/^[0-9]{4}$/.test(year)||Number(year)<1900))return null;
 if(provider!==null&&provider!=="all"&&!/^[a-zA-Z0-9_-]{1,64}$/.test(provider))return null;
 return {year:year===null||year==="all"?null:Number(year),provider:provider===null||provider==="all"?null:provider};
}
export function annualReportExportHref(year:string,provider:string){
 const params=new URLSearchParams();
 if(year!=="all")params.set("year",year);
 if(provider!=="all")params.set("provider",provider);
 return "/api/export/annual-report"+(params.size?"?"+params.toString():"");
}
