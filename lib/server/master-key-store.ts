import crypto from "node:crypto";
import fs from "node:fs";
import {execFileSync} from "node:child_process";

type Protection={protect:(key:Buffer)=>Buffer;unprotect:(payload:Buffer)=>Buffer};
type Options={rawPath:string;protectedPath:string;protection:Protection|null;allowCreate:boolean};
const code=(error:unknown)=>(error as NodeJS.ErrnoException)?.code;
function validateKey(key:Buffer){
 if(key.length!==32)throw Error("FinanceOS master key has an invalid length.");
 return key;
}
function readKeyFile(path:string,privateMode=false):Buffer|null{
 let stat:fs.Stats;
 try{stat=fs.lstatSync(path);}catch(error){if(code(error)==="ENOENT")return null;throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error("Invalid FinanceOS master key file.");
 if(privateMode&&process.platform!=="win32"&&(stat.mode&0o077)!==0)
   throw Error("FinanceOS master key permissions are too broad. Restrict the key file to the current user.");
 return fs.readFileSync(path);
}
/** Publish a complete key without overwriting an existing key. Hard links
 * are atomic on supported local filesystems. Fail closed if unsupported. */
export function publishKeyFile(path:string,payload:Buffer):boolean{
 const temp=path+"."+crypto.randomBytes(16).toString("hex")+".tmp";
 let fd:number|undefined,created=false;
 try{
   fd=fs.openSync(temp,"wx",0o600);created=true;
   fs.writeFileSync(fd,payload);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   try{fs.linkSync(temp,path);return true;}catch(error){if(code(error)==="EEXIST")return false;throw error;}
 }finally{
   if(fd!==undefined)fs.closeSync(fd);
   if(created)fs.unlinkSync(temp);
 }
}
function missing():never{throw Error("FinanceOS master key is missing. Restore the original key before using existing connections.");}
export function loadMasterKey({rawPath,protectedPath,protection,allowCreate}:Options):Buffer{
 if(!protection){
   if(readKeyFile(protectedPath)!==null)throw Error("Windows-protected master key requires its original Windows user.");
   const existing=readKeyFile(rawPath,true);
   if(existing)return validateKey(existing);
   if(!allowCreate)return missing();
   publishKeyFile(rawPath,crypto.randomBytes(32));
   const stored=readKeyFile(rawPath,true);
   return stored?validateKey(stored):missing();
 }
 const protectedKey=readKeyFile(protectedPath);
 const legacy=readKeyFile(rawPath,true);
 if(protectedKey){
   const key=validateKey(protection.unprotect(protectedKey));
   if(legacy){
     if(!key.equals(validateKey(legacy)))throw Error("Conflicting FinanceOS master keys; manual recovery required.");
     // A prior interrupted migration left both copies. Only delete an equal raw key.
     try{fs.unlinkSync(rawPath);}catch(error){if(code(error)!=="ENOENT")throw error;}
   }
   return key;
 }
 if(!legacy&&!allowCreate)return missing();
 const candidate=legacy?validateKey(legacy):crypto.randomBytes(32);
 const payload=protection.protect(candidate);
 if(!validateKey(protection.unprotect(payload)).equals(candidate))throw Error("Master key protection verification failed.");
 publishKeyFile(protectedPath,payload);
 const winner=readKeyFile(protectedPath);
 if(!winner)return missing();
 const key=validateKey(protection.unprotect(winner));
 if(legacy){
   if(!key.equals(candidate))throw Error("Conflicting FinanceOS master keys; manual recovery required.");
   try{fs.unlinkSync(rawPath);}catch(error){if(code(error)!=="ENOENT")throw error;}
 }
 return key;
}
function dpapi(operation:"Protect"|"Unprotect",input:Buffer):Buffer{
 // Only fixed operation names enter the command. Secret bytes go through stdin.
 const script="Add-Type -AssemblyName System.Security -ErrorAction Stop;"+
 "$ErrorActionPreference='Stop';"+
 "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());"+
 "$result=[System.Security.Cryptography.ProtectedData]::"+operation+
 "($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);"+
 "[Console]::Out.Write([Convert]::ToBase64String($result));";
 try{
   const output=execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(script,"utf16le").toString("base64")],
     {input:input.toString("base64"),encoding:"utf8",windowsHide:true,timeout:15000,stdio:["pipe","pipe","pipe"]}).trim();
   const bytes=Buffer.from(output,"base64");
   if(!bytes.length||bytes.toString("base64")!==output)throw Error("Invalid DPAPI response");
   return bytes;
 }catch{
   // Child process errors can contain stdout/stderr/arguments. Never expose them.
   throw Error("Windows DPAPI could not "+(operation==="Protect"?"protect":"unlock")+" the FinanceOS master key. Check your Windows user and key recovery.");
 }
}
// The existing master.key.dpapi file format is UTF-8 Base64, not binary.
export const windowsDpapi:Protection={
 protect:key=>Buffer.from(dpapi("Protect",key).toString("base64"),"utf8"),
 unprotect:payload=>{
   const encoded=payload.toString("utf8").trim(),bytes=Buffer.from(encoded,"base64");
   if(!bytes.length||bytes.toString("base64")!==encoded)throw Error("Invalid FinanceOS DPAPI key file.");
   return dpapi("Unprotect",bytes);
 }
};
