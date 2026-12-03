import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {randomBytes} from "node:crypto";
import {parseChatHistory,nextChatSequence,AI_CHAT_HISTORY_SCHEMA} from "../lib/shared/ai-chat-history.ts";
import {createChatHistoryStore,ChatHistoryConflict} from "../lib/server/ai-chat-history-store.ts";
import {encryptCredentialEnvelope,decryptCredentialEnvelope,parseCredentialEnvelope} from "../lib/server/credential-envelope.ts";
const history={schema:AI_CHAT_HISTORY_SCHEMA,threads:[{id:"chat-1",title:"Test",turns:[{id:"turn-2",question:"PRIVATE_QUESTION",topic:"budget",model:"local:1",receivedAt:"2026-12-03T10:00:00.000Z",summary:"PRIVATE_ANSWER",evidence:[{id:"budget-totals",title:"Budget",status:"observed",detail:"PRIVATE_FINANCIAL_DATA"}]}]}]};
test("history strictly validates bounded threads, identities, evidence and plain text",()=>{
 assert.deepEqual(parseChatHistory(history),history);assert.equal(nextChatSequence(history.threads),2);
 const change=p=>({...history,threads:[{...history.threads[0],...p}]});
 for(const v of [null,{...history,extra:true},change({title:"x".repeat(81)}),change({turns:[...history.threads[0].turns,...history.threads[0].turns]}),change({turns:[{...history.threads[0].turns[0],evidence:[]}]}),change({turns:[{...history.threads[0].turns[0],summary:"\u0000"}]})])assert.equal(parseChatHistory(v),null);
});
test("encrypted history round trip, profile isolation, stale revision and deletion",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"financeos-chat-history-"));
 try{
   const file=path.join(dir,"history.enc"),key=randomBytes(32);
   const codec={encrypt:v=>encryptCredentialEnvelope(v,key),decrypt:v=>decryptCredentialEnvelope(parseCredentialEnvelope(v),key)};
   const store=createChatHistoryStore(file,codec);
   assert.equal(store.read().revision,null);assert.equal(fs.existsSync(file),false);
   const saved=store.save(null,history);
   assert.deepEqual(createChatHistoryStore(file,codec).read(),saved);
   assert.ok(!fs.readFileSync(file,"utf8").includes("PRIVATE_"));
   assert.throws(()=>store.save(null,history),ChatHistoryConflict);
   const second=store.save(saved.revision,history);
   assert.notEqual(second.revision,saved.revision);
   assert.throws(()=>store.clear(saved.revision),ChatHistoryConflict);
   assert.equal(createChatHistoryStore(path.join(dir,"other.enc"),codec).read().revision,null);
   assert.equal(store.clear(second.revision).revision,null);assert.equal(fs.existsSync(file),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("corruption or missing key never silently overwrites saved history",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"financeos-chat-corrupt-"));
 try{
   const file=path.join(dir,"history.enc"),key=randomBytes(32);
   const codec={encrypt:v=>encryptCredentialEnvelope(v,key),decrypt:v=>decryptCredentialEnvelope(parseCredentialEnvelope(v),key)};
   const s=createChatHistoryStore(file,codec);const saved=s.save(null,history);
   const wrong=createChatHistoryStore(file,{...codec,decrypt:v=>decryptCredentialEnvelope(parseCredentialEnvelope(v),randomBytes(32))});
   assert.throws(()=>wrong.read());assert.throws(()=>wrong.save(saved.revision,history));
   fs.writeFileSync(file,"corrupt");assert.throws(()=>s.read());assert.throws(()=>s.clear(saved.revision));assert.equal(fs.readFileSync(file,"utf8"),"corrupt");
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
