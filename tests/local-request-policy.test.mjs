import test from "node:test";
import assert from "node:assert/strict";
import {localRequestRejection} from "../lib/shared/local-request-policy.ts";
const check=(host,origin,site,url="http://127.0.0.1:3000/api/export")=>{
 const headers={host};if(origin!==undefined)headers.origin=origin;if(site!==undefined)headers["sec-fetch-site"]=site;
 return localRequestRejection(new Request(url,{headers}));
};
test("local host syntax and origin use exact scheme host and port",()=>{
 for(const host of ["127.0.0.1:3000","localhost","[::1]:3000","LOCALHOST:80"])assert.equal(check(host),null);
 for(const host of ["","127.1","2130706433","0.0.0.0","localhost.evil.test","localhost:0","localhost:65536","localhost:abc","localhost:3000:1","localhost@evil.test","[::1]evil","::1","localhost,localhost"])assert.equal(check(host)?.status,403,host);
 assert.equal(check("127.0.0.1:3000","http://127.0.0.1:3000","same-origin"),null);
 assert.equal(check("[::1]:3000","http://[::1]:3000"),null);
 assert.equal(check("localhost:80","http://localhost"),null);
 for(const origin of ["http://localhost:3000","http://127.0.0.1:3001","https://127.0.0.1:3000","http://127.0.0.1:3000/path","http://evil.test","http://user@127.0.0.1:3000"])assert.equal(check("127.0.0.1:3000",origin)?.status,403,origin);
 assert.equal(check("localhost","null")?.status,400);
});
test("deny browser cross-site metadata even without Origin, retain CLI and address bar",()=>{
 for(const site of ["cross-site","same-site","unknown"])assert.equal(check("localhost",undefined,site)?.status,403);
 for(const site of [undefined,"none","same-origin"])assert.equal(check("localhost",undefined,site),null);
});
