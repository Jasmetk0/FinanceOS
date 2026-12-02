/** Per-download aliases preserve joins without exposing internal account,
 * holding or asset IDs. They are not stable identifiers across downloads. */
export function createAiExportAliases(){
 const maps={account:new Map<string,string>(),holding:new Map<string,string>(),asset:new Map<string,string>(),warning:new Map<string,string>()};
 function alias(kind:keyof typeof maps,id:string){
   const map=maps[kind];
   let value=map.get(id);
   if(value===undefined){value=kind+"-"+(map.size+1);map.set(id,value);}
   return value;
 }
 return {
   account<T extends {id:string;name:string}>(row:T){
     const id=alias("account",row.id);
     return {...row,id,name:id};
   },
   holding<T extends {id:string;assetId:string;accountId:string;accountName:string}>(row:T){
     const accountId=alias("account",row.accountId);
     return {...row,id:alias("holding",row.id),assetId:alias("asset",row.assetId),accountId,accountName:accountId};
   },
   asset<T extends {assetId:string}>(row:T){
     return {...row,assetId:alias("asset",row.assetId)};
   },
   warning(row:{id:string;title:string;detail:string;severity?:"info"|"warning"|"error"}){
     // Export only explicitly constructed fields. In particular, never
     // forward provider error text, connection labels or unknown warning IDs.
     const severity=row.severity==="error"||row.severity==="warning"||row.severity==="info"?row.severity:"info";
     const projected=(id:string,title:string,detail:string)=>({id,severity,title,detail});
     for(const prefix of ["reconciliation-","flows-"]){
       if(row.id.startsWith(prefix)){
         const id=alias("account",row.id.slice(prefix.length));
         return prefix==="flows-"
           ?projected(prefix+id,"Incomplete performance history: "+id,"Recorded cash-flow evidence is incomplete or absent.")
           :projected(prefix+id,"Unreconciled value: "+id,"Reported account value differs from classified positions and cash.");
       }
     }
     if(row.id.startsWith("connection-"))
       return projected(alias("warning",row.id),"Provider synchronization error","Review local connection diagnostics for details.");
     switch(row.id){
       case "largest-holding":return projected(row.id,"Position concentration","A recorded position meets the concentration screening threshold.");
       case "portfolio-performance-partial":return projected(row.id,"Incomplete portfolio performance","Recorded performance evidence is incomplete.");
       case "no-connections":return projected(row.id,"No live provider","No live connection or supported imported provider was detected.");
       default:return projected(alias("warning",row.id),"Additional local diagnostic","Detailed diagnostic text is available only in the local application.");
     }
   },
 };
}
