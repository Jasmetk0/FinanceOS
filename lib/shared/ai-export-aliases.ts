/** Per-download aliases preserve joins without exposing internal account,
 * holding or asset IDs. They are not stable identifiers across downloads. */
export function createAiExportAliases(){
 const maps={account:new Map<string,string>(),holding:new Map<string,string>(),asset:new Map<string,string>()};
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
   warning<T extends {id:string;title:string;detail:string}>(row:T){
     for(const prefix of ["reconciliation-","flows-"]){
       if(row.id.startsWith(prefix)){
         const id=alias("account",row.id.slice(prefix.length));
         return {...row,id:prefix+id,title:prefix==="flows-"?"Incomplete performance history: "+id:"Unreconciled value: "+id};
       }
     }
     return row;
   },
 };
}
