import test from "node:test";
import assert from "node:assert/strict";
import {suggestAiTopics} from "../lib/shared/ai-topic-routing.ts";
import {CHAT_ANALYSIS_QUESTIONS} from "../lib/shared/local-analysis.ts";
const ids=q=>suggestAiTopics(q).map(h=>h.topic);
test("Czech topic suggestions match explicit signals with or without accents",()=>{
 for(const [q,topic] of [
 ["Kolik budu mít za 20 let?","simulation"],
 ["Kolik dividend jsem dostal?","income"],
 ["Jaké jsou moje výdaje?","budget"],
 ["Jaká je míra úspor?","savings"],
 ["Jaká je hodnota portfolia?","portfolio"],
 ["Je portfolio diverzifikované?","risk"],
 ["Je XIRR podložený?","performance"],
 ["Jsou data zastaralá?","data"],
 ["KOLIK DIVIDEND JSEM DOSTAL?","income"],
 ["Jaka je mira uspor?","savings"],
 ])assert.deepEqual(ids(q),[topic],q);
});
test("multiple explicit topics remain separate choices; ambiguous or unsupported questions abstain",()=>{
 assert.deepEqual(ids("Porovnej dividendy a výdaje"),["income","budget"]);
 assert.deepEqual(ids("Jaká bude hodnota portfolia za 20 let?"),["simulation","portfolio"]);
 for(const q of ["A co dál?","Co mám koupit?","Jaká bude cena IREN?","Jak se dnes máš?","Příjem","firewall","dividendový?\n","x".repeat(301),null,{},42])
   assert.deepEqual(ids(q),[],String(q));
});
test("router emits only existing topic IDs, unique stable results and fixed reasons",()=>{
 const q="FIRE dividendy výdaje míra úspor hodnota portfolia koncentrace XIRR aktuálnost";
 const result=suggestAiTopics(q);
 assert.equal(result.length,8);
 assert.equal(new Set(result.map(h=>h.topic)).size,8);
 assert.ok(result.every(h=>CHAT_ANALYSIS_QUESTIONS.some(t=>t.id===h.topic)&&h.reason.length>0));
 assert.deepEqual(suggestAiTopics(q),result);
});

test("new five scopes have distinct Czech signals without automatic selection",()=>{
 for(const [q,topic] of [
 ["Kolik musím měsíčně investovat?","goal-optimization"],
 ["Jaký je můj uložený finanční cíl?","goal"],
 ["Jaké je historické maximum portfolia?","history"],
 ["Kolik jsem nakoupil akcií?","trades"],
 ["Jak si vede moje pozice IREN?","position"],
 ["Jaky je nerealizovany zisk?","position"]
 ])assert.ok(ids(q).includes(topic),q);
 const all="potřebný měsíční vklad cílový věk ATH historie obchodů moje pozice FIRE dividendy výdaje míra úspor hodnota portfolia koncentrace XIRR aktuálnost";
 assert.deepEqual(new Set(ids(all)),new Set(CHAT_ANALYSIS_QUESTIONS.map(q=>q.id)));
 assert.deepEqual(ids("A co dál?"),[]);
 assert.deepEqual(ids("Jaká bude cena IREN?"),[]);
});
