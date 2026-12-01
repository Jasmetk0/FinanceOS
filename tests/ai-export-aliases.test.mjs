import test from "node:test";
import assert from "node:assert/strict";
import {createAiExportAliases} from "../lib/shared/ai-export-aliases.ts";

test("export aliases preserve exact account joins even for duplicate names and separate ID namespaces",()=>{
 const a=createAiExportAliases();
 const first=a.account({id:"private-1",name:"PRIVATE",value:20});
 const second=a.account({id:"private-2",name:"PRIVATE",value:40});
 const h=a.holding({id:"private-1",assetId:"private-1",accountId:"private-2",accountName:"PRIVATE",value:15});
 const p=a.account({id:"private-2",name:"PRIVATE",returnPct:null});
 const coverage=a.asset({assetId:"private-1",symbol:"ETF"});
 const warning=a.warning({id:"flows-private-2",title:"PRIVATE",detail:"1 missing flow"});
 assert.notEqual(first.id,second.id);
 assert.equal(h.accountId,second.id);
 assert.equal(h.accountName,second.name);
 assert.equal(p.id,second.id);
 assert.equal(h.assetId,coverage.assetId);
 assert.notEqual(h.id,h.assetId);
 assert.equal(warning.id,"flows-"+second.id);
 assert.equal(p.returnPct,null);
 assert.equal(h.value,15);
 assert.ok(!JSON.stringify({first,second,h,p,coverage,warning}).includes("PRIVATE"));
 assert.ok(!JSON.stringify({first,second,h,p,coverage,warning}).includes("private-"));
});
test("aliases are local to a single export and leave input unchanged",()=>{
 const row={id:"original",name:"Personal name"};
 const a=createAiExportAliases();a.account({id:"other",name:"Other"});
 assert.equal(a.account(row).id,"account-2");
 assert.equal(createAiExportAliases().account(row).id,"account-1");
 assert.deepEqual(row,{id:"original",name:"Personal name"});
});
