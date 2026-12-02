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

test("warning projection never forwards free text or unknown identifiers",()=>{
 const a=createAiExportAliases();
 const rows=["connection-PRIVATE-PROVIDER","unknown-PRIVATE-ID","flows-PRIVATE-ACCOUNT","reconciliation-PRIVATE-ACCOUNT","largest-holding","portfolio-performance-partial","no-connections"].map(id=>({
   id,title:"PRIVATE TITLE",detail:"PRIVATE ERROR secret",severity:"error",extra:"PRIVATE EXTRA"
 }));
 const output=rows.map(a.warning);
 assert.ok(!JSON.stringify(output).includes("PRIVATE"));
 assert.ok(output.every(r=>r.severity==="error"&&Object.keys(r).length===4));
 assert.equal(output[0].id,"warning-1");
 assert.equal(output[1].id,"warning-2");
 assert.equal(output[2].id,"flows-account-1");
 assert.equal(output[3].id,"reconciliation-account-1");
 assert.equal(output[4].id,"largest-holding");
 assert.equal(a.warning(rows[0]).id,output[0].id);
 assert.equal(rows[0].detail,"PRIVATE ERROR secret");
});
