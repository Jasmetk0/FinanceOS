// Internally authored question-only metric dataset. Scope supplied by user.
// Four training, one validation, two evaluation phrases per class.
// clarify means no single metric can safely be selected.
import {pathToFileURL} from "node:url";
import {sample} from "./build-ai-knowledge-pilot.mjs";
import {buildFinancialKnowledge} from "../lib/shared/ai-metric-grounding.ts";
import {buildLocalAnswerPreview} from "../lib/shared/ai-local-answer.ts";
import {validLocalQuestion} from "../lib/shared/local-analysis.ts";

const corpus={
 budget:{
  "budget-gross":["Kolik činily všechny příjmy?","Příjmy celkem včetně darů.","Součet všech přijatých příjmů.","Celkové příjmy se všemi příplatky.","Jaké byly celkové příjmy?","Kolik peněz celkem přiteklo z příjmů i odměn?","Ukaž celkový souhrn přijatých peněz."],
  "budget-income":["Kolik běžně vydělávám?","Příjmy bez darů a odměn.","Jaké jsou běžné příjmy?","Součet obyčejných příjmů.","Příjem bez cashbacku a úroků.","Kolik činí samotné příjmy bez dalších složek?","Odděl standardní příjmy od ostatních."],
  "budget-gifts":["Kolik jsem dostal darem?","Souhrn darů.","Ukaž přijaté dary.","Peníze získané jako dárek.","Jak vysoké byly dary?","Kolik mi ostatní darovali?","Celková částka peněžních darů."],
  "budget-interest":["Úroky na účtech v rozpočtu.","Kolik mi připsali na úrocích?","Součet úroků v příjmech.","Výnos z úročení hotovosti v evidenci.","Jaké byly úroky?","Kolik peněz pochází z úročení?","Přijatá úroková složka rozpočtu."],
  "budget-cashback":["Kolik mi vrátili za platby kartou?","Souhrn cashbacku.","Ukaž cashback za nákupy.","Odměny za platby kartou.","Jak vysoký je cashback?","Kolik peněz jsem získal zpět díky karetním odměnám?","Sečtené odměny za používání karty."],
  "budget-expenses":["Kolik jsem utratil?","Výdaje po refundacích.","Čistá útrata.","Součet nákladů po vrácení peněz.","Jaké jsou evidované výdaje?","Kolik peněz odešlo na spotřebu po vrácených platbách?","Ukaž, co mě stála útrata po vratkách."],
  "budget-net":["Kolik zbývá po odečtení výdajů?","Čisté cash flow.","Příjmy minus útrata v korunách.","Peněžní tok po výdajích.","Jaký je čistý peněžní tok?","Jaký přebytek v korunách vznikl?","Kolik mi z příjmů po placení zůstalo?"],
  "budget-savings":["Míra úspor.","Kolik procent příjmů ušetřím?","Podíl úspor k příjmům.","Procento neutracených příjmů.","Jaká je procentní míra úspor?","Kolik haléřů z každé přijaté koruny zbude?","Ukaž úspory jako procentní podíl příjmů."],
  clarify:["Jak se mi daří?","Ukaž výdaje a dary.","Co mám změnit?","Zaplať mi fakturu.","Kolik mám všeho?","Porovnej běžné příjmy i cashback.","Jakou útratu budu mít příští rok?"],
 },
 portfolio:{
  "portfolio-value":["Hodnota portfolia.","Kolik mají investice dohromady hodnotu?","Aktuální ocenění investičních účtů.","Celkový stav investičního majetku.","Jaká je hodnota investičních účtů?","Na kolik jsou oceněné všechny moje investice?","Kolik korun dnes představuje evidovaný investiční majetek?"],
  "portfolio-deposits":["Celkové vklady.","Kolik jsem vložil před odečtením výběrů?","Součet všech investičních vkladů.","Hrubé vklady na investiční účty.","Jak vysoké byly hrubé vklady?","Kolik jsem celkem poslal dovnitř bez ohledu na výběry?","Ukaž všechny příchozí investiční vklady."],
  "portfolio-withdrawals":["Kolik jsem vybral?","Výběry z investičních účtů.","Součet vybraných peněz.","Celkové výběry z portfolia.","Jak vysoké byly výběry?","Kolik kapitálu jsem stáhl z investic?","Peníze vyvedené z investičního účtu."],
  "portfolio-net":["Čisté vklady.","Vklady po odečtení výběrů.","Kolik jsem čistě vložil?","Vložený kapitál minus vybrané peníze.","Jaké jsou čisté vklady do investic?","Kolik vlastních peněz přišlo po započtení odchozích výběrů?","Ukaž rozdíl vkladů a výběrů."],
  "portfolio-rewards":["Externí odměny.","Odměny připsané zvenčí.","Jaké jsou vnější investiční odměny?","Součet externích odměn v kapitálu.","Kolik činí externí odměny?","Jak vysoké jsou odměny od třetích stran?","Část kapitálu tvořená vnějšími bonusy."],
  "portfolio-capital":["Kapitál pro výpočet výkonnosti.","Základ pro měření investičního výsledku.","Čisté vklady plus externí odměny jako základ.","Z jakého kapitálu počítáme výnos?","Jaký kapitál je základem výkonnosti?","Jak velká částka slouží jako jmenovatel prosté návratnosti?","Ukaž externí kapitál použitý při měření zisku."],
  "portfolio-profit":["Investiční zisk v korunách.","Kolik jsem vydělal investováním?","Odhad zisku nebo ztráty.","Rozdíl ocenění a kapitálu pro výkonnost.","Jaký je investiční zisk?","O kolik korun jsou investice nad či pod základem?","Ukaž peněžní investiční výsledek."],
  "portfolio-rate":["Jednoduchá výnosnost.","Investiční výsledek v procentech.","Prostý procentní výnos.","Jaké je jednoduché zhodnocení?","Kolik procent činí jednoduchá výnosnost?","Jaký je relativní výsledek vůči kapitálu?","Ukaž prostou návratnost jako procento."],
  clarify:["Jak investovat dál?","Hodnota portfolia a čisté vklady.","Kup akcie.","Jaký je zisk i výnosnost?","Co bude příští měsíc?","Vypiš hrubé vklady a výběry dohromady jako dvě hodnoty.","Předpověz hodnotu investic za rok."],
 },
 position:{
  "position-value":["Hodnota pozice.","Kolik stojí všechny držené kusy?","Ocenění konkrétní držby.","Jaká je korunová hodnota akcie v účtu?","Jak velká je hodnota pozice?","Na kolik vychází celé evidované držení daného titulu?","Ukaž celkovou částku za tuto držbu."],
  "position-pnl":["Nerealizovaný zisk.","Nerealizovaný výsledek pozice.","Kolik je nezrealizovaná ztráta?","Zisk nebo ztráta z dosud držených kusů.","Jaký mám nerealizovaný výsledek?","Kolik korun jsem zatím v plusu či mínusu na otevřené držbě?","Ukaž peněžní výsledek neuzavřené investice."],
  "position-quantity":["Počet kusů.","Kolik akcií držím?","Množství této pozice.","Evidovaný počet držených jednotek.","Jaké je množství pozice?","Kolik jednotek daného titulu mám v evidenci?","Ukaž počet držených podílů."],
  clarify:["Je to dobrá akcie?","Hodnota pozice a počet kusů.","Prodej všechny kusy.","Jaký bude kurz zítra?","Co s pozicí?","Uveď množství i nerealizovaný výsledek.","Předpověz cenu této akcie."],
 },
 goal:{
  "goal-income":["Cílový měsíční příjem.","Kolik chci měsíčně čerpat?","Deklarovaný příjem ve finančním cíli.","Plánovaný měsíční výběr v dnešních korunách.","Jaký je cílový měsíční příjem?","Jakou částku měsíčně si přeji z kapitálu dostávat?","Ukaž nastavené peníze na měsíc v dnešních cenách."],
  "goal-rate":["Míra výběru.","Nastavené procento ročního čerpání.","Jakou roční sazbu výběru jsem zvolil?","Podíl kapitálu vybíraný ročně.","Jaká je deklarovaná míra výběru?","Kolik procent kapitálu mám v plánu čerpat za rok?","Ukaž nastavenou roční čerpací sazbu."],
  "goal-capital":["Potřebný kapitál.","Cílový kapitál pro nastavený příjem.","Jak velký majetek odpovídá cíli?","Aritmeticky nutná částka pro cíl.","Jaký je potřebný kapitál?","Kolik majetku vyžaduje uložená kombinace příjmu a míry čerpání?","Ukaž odvozenou celkovou částku k dosažení cíle."],
  clarify:["Kdy budu bohatý?","Cílový příjem a míra výběru.","Změň mi finanční cíl.","Zaruč splnění cíle.","Jak se k němu dostanu?","Jaký je potřebný kapitál i roční míra výběru?","Předpověz, jestli budu mít dost peněz."],
 }
};

export function metricFixture(){
 const result={schema:"financeos-metric-classifier-fixture-v1",scopes:{}};
 for(const [scope,classes] of Object.entries(corpus)){
   const evidence=sample(scope,0,"train").evidence;
   const ids=buildFinancialKnowledge(evidence).facts.map(f=>f.id);
   if(ids.length+1!==Object.keys(classes).length||!ids.every(id=>Object.hasOwn(classes,id)))throw Error("Metric inventory mismatch");
   const labels=[...ids,"clarify"],seen=new Set(),splits={train:[],validation:[],evaluation:[]};
   for(const label of labels){
     if(classes[label].length!==7)throw Error("Wrong metric class count");
     for(const [i,question] of classes[label].entries()){
       const key=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
       if(!validLocalQuestion(question)||!key||seen.has(key))throw Error("Invalid or duplicate metric question");
       seen.add(key);
       const baseline=buildLocalAnswerPreview(question,scope,evidence).facts.map(f=>f.id);
       splits[i<4?"train":i===4?"validation":"evaluation"].push({question,label,baseline});
     }
   }
   result.scopes[scope]={labels,...splits};
 }
 return result;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(metricFixture()));
