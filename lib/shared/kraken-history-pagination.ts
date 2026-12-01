type Item=Record<string,unknown>;
type Options={
 field:"trades"|"ledger";
 stopAtKnownPage:boolean;
 read:(offset:number)=>Promise<unknown>;
 known:(entries:Array<[string,Item]>)=>boolean;
};
function object(value:unknown):value is Item{return value!==null&&typeof value==="object"&&!Array.isArray(value);}
/** Offset pages can shift while Kraken receives trades. Fail closed on observable
 * inconsistencies; a stable count is necessary, not proof of completeness. */
export async function collectKrakenHistory({field,stopAtKnownPage,read,known}:Options){
 const entries:Array<[string,Item]>=[],seen=new Set<string>();
 let offset=0,pagesScanned=0,providerCount:number|null=null;
 while(true){
   const response=await read(offset);pagesScanned++;
   if(!object(response)||!object(response[field])||typeof response.count!=="number"||
      !Number.isSafeInteger(response.count)||response.count<0)throw Error("Invalid Kraken history page");
   if(providerCount!==null&&response.count!==providerCount)throw Error("Kraken history count changed during pagination; retry");
   providerCount=response.count;
   const page:Array<[string,Item]>=[];
   for(const [id,value] of Object.entries(response[field])){
     if(!id.trim()||!object(value)||seen.has(id))throw Error("Invalid or repeated Kraken history entry");
     seen.add(id);page.push([id,value]);
   }
   if(offset+page.length>providerCount||(!page.length&&offset<providerCount))throw Error("Incomplete Kraken history page");
   if(stopAtKnownPage&&page.length&&known(page))return {entries,pagesScanned,providerCount,complete:false};
   entries.push(...page);offset+=page.length;
   if(offset===providerCount)return {entries,pagesScanned,providerCount,complete:true};
 }
}
