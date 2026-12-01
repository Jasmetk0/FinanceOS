import {getMasterKeyPath,getProtectedMasterKeyPath} from "@/lib/server/paths";
import {loadMasterKey,windowsDpapi} from "./master-key-store";
import {encryptCredentialEnvelope,decryptCredentialEnvelope,parseCredentialEnvelope} from "./credential-envelope";

let cachedMasterKey:Buffer|null=null;
function getMasterKey(allowCreate:boolean){
 if(!cachedMasterKey)cachedMasterKey=loadMasterKey({
  rawPath:getMasterKeyPath(),protectedPath:getProtectedMasterKeyPath(),
  protection:process.platform==="win32"?windowsDpapi:null,allowCreate
 });
 return cachedMasterKey;
}

export function encryptJson(value:unknown,allowCreate=false):string{
 return encryptCredentialEnvelope(value,getMasterKey(allowCreate));
}
export function decryptJson<T>(payload:string):T{
 // Reject malformed ciphertext before touching key files. Decryption never creates a key.
 const envelope=parseCredentialEnvelope(payload);
 return decryptCredentialEnvelope<T>(envelope,getMasterKey(false));
}
