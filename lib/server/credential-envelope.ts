import crypto from "node:crypto";
const VERSION="v1";
type Envelope={iv:Buffer;tag:Buffer;ciphertext:Buffer};
function canonicalBase64(value:string){
 const bytes=Buffer.from(value,"base64");
 if(!value||bytes.toString("base64")!==value)throw Error("Unsupported encrypted credential format.");
 return bytes;
}
export function parseCredentialEnvelope(payload:string):Envelope{
 const parts=payload.split(":");
 if(parts.length!==4||parts[0]!==VERSION)throw Error("Unsupported encrypted credential format.");
 const [iv,tag,ciphertext]=parts.slice(1).map(canonicalBase64);
 if(iv.length!==12||tag.length!==16||!ciphertext.length)throw Error("Unsupported encrypted credential format.");
 return {iv,tag,ciphertext};
}
export function encryptCredentialEnvelope(value:unknown,key:Buffer):string{
 const iv=crypto.randomBytes(12);
 const cipher=crypto.createCipheriv("aes-256-gcm",key,iv,{authTagLength:16});
 const plaintext=Buffer.from(JSON.stringify(value),"utf8");
 const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
 return [VERSION,iv.toString("base64"),cipher.getAuthTag().toString("base64"),ciphertext.toString("base64")].join(":");
}
export function decryptCredentialEnvelope<T>({iv,tag,ciphertext}:Envelope,key:Buffer):T{
 try{
   const decipher=crypto.createDecipheriv("aes-256-gcm",key,iv,{authTagLength:16});
   decipher.setAuthTag(tag);
   const clear=Buffer.concat([decipher.update(ciphertext),decipher.final()]);
   return JSON.parse(clear.toString("utf8")) as T;
 }catch{
   throw Error("FinanceOS encrypted credentials could not be authenticated. Check the original master key.");
 }
}
