type Rejection={status:400|403;message:string};
const denied=(message:string):Rejection=>({status:403,message});
function loopbackHost(host:string,protocol:string):URL|null{
 // Deliberately reject credentials, whitespace, alternate numeric IP forms,
 // arbitrary subdomains and unbracketed IPv6 rather than normalizing them.
 const match=/^(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/i.exec(host);
 if(!match||match[2]!==undefined&&(Number(match[2])<1||Number(match[2])>65535))return null;
 try{return new URL(protocol+"//"+host);}catch{return null;}
}
export function localRequestRejection(request:Request):Rejection|null{
 const protocol=new URL(request.url).protocol;
 if(protocol!=="http:"&&protocol!=="https:")return denied("Unsupported local request scheme.");
 const host=loopbackHost(request.headers.get("host")??"",protocol);
 if(!host)return denied("FinanceOS is available only from localhost.");
 const site=request.headers.get("sec-fetch-site");
 if(site!==null&&!["same-origin","none"].includes(site))return denied("Cross-origin browser requests are not allowed.");
 const origin=request.headers.get("origin");
 if(origin!==null){
   let parsed:URL;
   try{parsed=new URL(origin);}catch{return {status:400,message:"Invalid request origin."};}
   // Origin is a serialized origin, not a URL with path, userinfo or query.
   if(parsed.username||parsed.password||parsed.pathname!=="/"||parsed.search||parsed.hash||
      parsed.origin!==origin||!loopbackHost(parsed.host,parsed.protocol)||parsed.origin!==host.origin)
     return denied("Cross-origin requests are not allowed.");
 }
 return null;
}
