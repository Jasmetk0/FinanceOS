import {openSync,fstatSync,readSync,closeSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {loadSemanticRuntimePackage,MAX_COMPRESSED_BYTES} from "../training/semantic-runtime-package.mjs";
// Bounded read: no unbounded readFile on a path that may change size.
export function readSemanticRuntimeBytes(path){
 const fd=openSync(path,"r");
 try{
   const stat=fstatSync(fd);
   if(!stat.isFile()||stat.size<1||stat.size>MAX_COMPRESSED_BYTES)throw Error("Invalid runtime package file size");
   const bytes=Buffer.alloc(stat.size);
   let offset=0;
   while(offset<bytes.length){
     const n=readSync(fd,bytes,offset,bytes.length-offset,null);
     if(!n)throw Error("Truncated runtime package file");
     offset+=n;
   }
   if(readSync(fd,Buffer.alloc(1),0,1,null)!==0)throw Error("Runtime package file grew during read");
   return bytes;
 }finally{closeSync(fd);}
}
export function readSemanticRuntimePackage(path){return loadSemanticRuntimePackage(readSemanticRuntimeBytes(path));}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,path,...rest]=process.argv.slice(2);
 if(flag!=="--verify-research-package"||!path||rest.length){
   console.error("Usage: node scripts/load-ai-semantic-runtime-package.mjs --verify-research-package package.json.gz");process.exitCode=2;
 }else console.log(JSON.stringify(readSemanticRuntimePackage(path).metadata,null,2));
}
