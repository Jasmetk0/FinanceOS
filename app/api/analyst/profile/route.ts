import path from "node:path";
import {localOnly} from "@/lib/server/local-only";
import {getFinanceOsDataDir} from "@/lib/server/paths";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {loadMasterKey,windowsDpapi} from "@/lib/server/master-key-store";
import {encryptCredentialEnvelope,decryptCredentialEnvelope,parseCredentialEnvelope} from "@/lib/server/credential-envelope";
import {createEncryptedProfileStore,ProfileRevisionConflict,type EncryptedProfileState} from "@/lib/server/encrypted-profile-store";
import {emptyPersonalProfile,parsePersonalProfile,type AiPersonalProfile} from "@/lib/shared/ai-personal-profile";
import {validHistoryRevision} from "@/lib/shared/ai-chat-history";
import {readModelApproval} from "@/lib/server/model-approval";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
function gate(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(isPreviewMode())return Response.json({error:"Osobní profil AI je v Preview zakázaný."},{status:403,headers});
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 return null;
}
function store(){
 const dir=getFinanceOsDataDir();
 const key=(allowCreate:boolean)=>loadMasterKey({rawPath:path.join(dir,"ai-personal.key"),protectedPath:path.join(dir,"ai-personal.key.dpapi"),protection:process.platform==="win32"?windowsDpapi:null,allowCreate});
 return createEncryptedProfileStore(path.join(dir,"ai-personal.enc"),{
   encrypt:(v:AiPersonalProfile,create:boolean)=>encryptCredentialEnvelope(v,key(create)),
   decrypt:(v:string)=>decryptCredentialEnvelope(parseCredentialEnvelope(v),key(false))
 },parsePersonalProfile,emptyPersonalProfile,16384);
}
const response=(s:EncryptedProfileState<AiPersonalProfile>)=>Response.json({revision:s.revision,profile:s.value},{headers});
const failed=(e:unknown)=>Response.json({error:e instanceof ProfileRevisionConflict?"Uložený profil se změnil. Nejdříve jej načti.":"Profil nelze bezpečně zpracovat."},{status:e instanceof ProfileRevisionConflict?409:500,headers});
export async function GET(request:Request){
 const blocked=gate(request);if(blocked)return blocked;
 try{return response(store().read());}catch(e){return failed(e);}
}
export async function POST(request:Request){
 const blocked=gate(request);if(blocked)return blocked;
 let raw:unknown;try{raw=await readModelApproval(request);}catch{return Response.json({error:"Neplatný obsah profilu."},{status:400,headers});}
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return Response.json({error:"Neplatný obsah profilu."},{status:400,headers});
 const r=raw as Record<string,unknown>;
 if(!validHistoryRevision(r.revision)||r.confirmed!==true||!((r.action==="save"&&Object.keys(r).length===4&&parsePersonalProfile(r.profile))||(r.action==="clear"&&Object.keys(r).length===3)))return Response.json({error:"Neplatný obsah profilu."},{status:400,headers});
 try{return response(r.action==="save"?store().save(r.revision,r.profile):store().clear(r.revision));}catch(e){return failed(e);}
}
