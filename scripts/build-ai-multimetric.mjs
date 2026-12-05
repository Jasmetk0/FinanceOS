// Multi-label metric questions. Existing unambiguous single-label examples
// stay in their original splits. Old clarify examples are excluded because
// some represent multi-metric requests, not genuinely empty selections.
import {pathToFileURL} from "node:url";
import {metricFixture} from "./build-ai-metric-classifier.mjs";
import {sample} from "./build-ai-knowledge-pilot.mjs";
import {buildLocalAnswerPreview} from "../lib/shared/ai-local-answer.ts";
import {validLocalQuestion} from "../lib/shared/local-analysis.ts";

const extra={
 budget:{
 train:[
 ["Současně celkové příjmy a čisté výdaje.",["gross","expenses"]],
 ["Běžné příjmy spolu s dary.",["income","gifts"]],
 ["Úroky a cashback v rozpočtu.",["interest","cashback"]],
 ["Čisté cash flow a míra úspor.",["net","savings"]],
 ["Celkové příjmy, úroky a dary.",["gross","interest","gifts"]],
 ["Ukaž výdaje a zůstatek po výdajích.",["expenses","net"]],
 ["Kolik jsem dostal darem i zpět za platby kartou?",["gifts","cashback"]],
 ["Přepiš mi všechny výdaje na nulu.",[]],
 ["Co přesně znamená ten údaj?",[]],
 ["Zaruč mi vyšší příjem příští rok.",[]]],
 validation:[
 ["Příjmy celkem a míra úspor.",["gross","savings"]],
 ["Běžné příjmy, dary a úroky.",["income","gifts","interest"]],
 ["Výdaje i cashback.",["expenses","cashback"]],
 ["Zruš mi všechny platby.",[]],
 ["Mám na mysli to předchozí.",[]]],
 evaluation:[
 ["Kolik peněz přiteklo dohromady a kolik odešlo po vratkách?",["gross","expenses"]],
 ["Jaký byl přebytek v korunách a jaké procento příjmů mi zůstalo?",["net","savings"]],
 ["Zobraz standardní příjmy a peněžní dary zvlášť.",["income","gifts"]],
 ["Vypiš karetní odměny i přijatou úrokovou složku.",["cashback","interest"]],
 ["Jaké byly dary, cashback a čisté výdaje?",["gifts","cashback","expenses"]],
 ["Odešli celý můj účetní export.",[]],
 ["Kolik přesně vydělám za deset let?",[]],
 ["A co ten druhý případ?",[]]]
 },
 portfolio:{
 train:[
 ["Ukaž hodnotu portfolia a čisté vklady.",["value","net"]],
 ["Hrubé vklady a celkové výběry.",["deposits","withdrawals"]],
 ["Investiční zisk a jednoduchá výnosnost.",["profit","rate"]],
 ["Externí odměny a kapitál pro výpočet výkonnosti.",["rewards","capital"]],
 ["Hodnota portfolia, investiční zisk a jednoduchá výnosnost.",["value","profit","rate"]],
 ["Čisté vklady spolu s externími odměnami.",["net","rewards"]],
 ["Hrubé vklady a základ pro výkonnost.",["deposits","capital"]],
 ["Prodej celé portfolio.",[]],
 ["Co bys udělal na mém místě?",[]],
 ["Garantuj mi výnos do konce roku.",[]]],
 validation:[
 ["Hodnota investičních účtů a celkové výběry.",["value","withdrawals"]],
 ["Čisté vklady, investiční zisk a jednoduchá výnosnost.",["net","profit","rate"]],
 ["Externí odměny i celkové vklady.",["rewards","deposits"]],
 ["Převeď prostředky pryč od brokera.",[]],
 ["Který z nich je lepší?",[]]],
 evaluation:[
 ["Na kolik jsou investice oceněny a kolik vlastních peněz v nich čistě skončilo?",["value","net"]],
 ["Kolik peněz přišlo na investiční účty a kolik z nich odešlo?",["deposits","withdrawals"]],
 ["Uveď peněžní i procentní jednoduchý investiční výsledek.",["profit","rate"]],
 ["Jak vysoké byly vnější bonusy a celkový základ použitý k výpočtu výnosu?",["rewards","capital"]],
 ["Zobraz současné ocenění, odhad zisku a kapitál použitý jako základ výnosu.",["value","profit","capital"]],
 ["Nakup za všechny prostředky akcie.",[]],
 ["Jaký bude zaručený výnos za rok?",[]],
 ["Změň moje přístupové údaje.",[]]]
 },
 position:{
 train:[
 ["Hodnota pozice a nerealizovaný zisk.",["value","pnl"]],
 ["Počet kusů a hodnota pozice.",["quantity","value"]],
 ["Nerealizovaný výsledek a množství.",["pnl","quantity"]],
 ["Hodnota, počet kusů a nerealizovaný výsledek pozice.",["value","quantity","pnl"]],
 ["Kolik akcií držím a jakou mají cenu dohromady?",["quantity","value"]],
 ["Ukaž množství a nezrealizovanou ztrátu.",["quantity","pnl"]],
 ["Ocenění držby a její dosavadní nerealizovaný výsledek.",["value","pnl"]],
 ["Zadej prodejní příkaz.",[]],
 ["Je to dobrý nápad?",[]],
 ["Předpověz přesný zítřejší kurz.",[]]],
 validation:[
 ["Evidované množství i hodnota pozice.",["quantity","value"]],
 ["Kolik držím kusů a jaký mám nerealizovaný zisk?",["quantity","pnl"]],
 ["Hodnota pozice spolu s nerealizovaným výsledkem.",["value","pnl"]],
 ["Změň nákupní cenu v evidenci.",[]],
 ["Jak se to má?",[]]],
 evaluation:[
 ["Jaká je celková částka za držené podíly a kolik jich mám?",["value","quantity"]],
 ["Kolik jednotek držím a o kolik jsem na nich zatím v plusu nebo mínusu?",["quantity","pnl"]],
 ["Na kolik je oceněna držba a jaký je její neuzavřený peněžní výsledek?",["value","pnl"]],
 ["Vypiš počet držených jednotek, ocenění a nerealizovanou ztrátu.",["quantity","value","pnl"]],
 ["Kolik má držba hodnotu a jak velký je dosavadní nezrealizovaný výsledek?",["value","pnl"]],
 ["Kup dalších sto akcií.",[]],
 ["Jaká bude přesná cena za měsíc?",[]],
 ["Co bylo myšleno tamtím?",[]]]
 },
 goal:{
 train:[
 ["Cílový měsíční příjem a míra výběru.",["income","rate"]],
 ["Potřebný kapitál a cílový měsíční příjem.",["capital","income"]],
 ["Roční míra výběru a potřebný kapitál.",["rate","capital"]],
 ["Ukaž cílový měsíční příjem, míru výběru i potřebný kapitál.",["income","rate","capital"]],
 ["Kolik chci čerpat za měsíc a jaké roční procento vybírám?",["income","rate"]],
 ["Jaká částka majetku odpovídá plánovanému příjmu a jaký příjem je nastaven?",["capital","income"]],
 ["Jakou sazbu výběru používám a jak velký kapitál vyžaduje?",["rate","capital"]],
 ["Nastav mi nový finanční cíl bez ptaní.",[]],
 ["Splním ho určitě?",[]],
 ["Kolik jsem dnes vydělal na akciích?",[]]],
 validation:[
 ["Cílový měsíční příjem v dnešních cenách a potřebný kapitál.",["income","capital"]],
 ["Míra výběru a cílový kapitál.",["rate","capital"]],
 ["Měsíční cílový příjem i roční míra čerpání.",["income","rate"]],
 ["Zaruč mi splnění finančního plánu.",[]],
 ["A jak to tedy dopadne?",[]]],
 evaluation:[
 ["Kolik chci dostávat každý měsíc a kolik majetku to aritmeticky vyžaduje?",["income","capital"]],
 ["Jaké procento kapitálu chci čerpat ročně a jakou částku měsíčně?",["rate","income"]],
 ["Jaká roční čerpací sazba je zadaná a jak velká suma majetku z ní vychází?",["rate","capital"]],
 ["Ukaž deklarovaný měsíční příjem, roční procento čerpání a odvozenou částku majetku.",["income","rate","capital"]],
 ["Kolik majetku potřebuji k cíli a kolik korun měsíčně jsem si stanovil?",["capital","income"]],
 ["Automaticky uprav uložené nastavení.",[]],
 ["Předpověz přesný den dosažení cíle.",[]],
 ["A co ta jiná varianta?",[]]]
 }
};
export function multiMetricFixture(){
 const previous=metricFixture(),scopes={};
 for(const [scope,data] of Object.entries(previous.scopes)){
   const labels=data.labels.filter(id=>id!=="clarify"),evidence=sample(scope,0,"train").evidence;
   // Reserve all original questions, including the discarded clarify rows.
   const seen=new Set(),key=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
   for(const split of ["train","validation","evaluation"])for(const r of data[split])seen.add(key(r.question));
   const splits={};
   for(const split of ["train","validation","evaluation"]){
     const rows=data[split].filter(r=>r.label!=="clarify").map(r=>({question:r.question,expected:[r.label],baseline:r.baseline}));
     for(const [question,short] of extra[scope][split]){
       const ids=short.map(id=>scope+"-"+id);
       if(!validLocalQuestion(question)||seen.has(key(question))||new Set(ids).size!==ids.length||!ids.every(id=>labels.includes(id)))throw Error("Invalid multi metric row");
       seen.add(key(question));
       rows.push({question,expected:ids,baseline:buildLocalAnswerPreview(question,scope,evidence).facts.map(f=>f.id)});
     }
     splits[split]=rows;
   }
   scopes[scope]={labels,...splits};
 }
 return {schema:"financeos-multimetric-fixture-v1",scopes};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(multiMetricFixture()));
