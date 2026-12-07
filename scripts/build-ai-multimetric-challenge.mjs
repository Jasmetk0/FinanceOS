// Fresh development challenge. Never used for fitting or threshold selection.
// Authored internally after earlier results: not a blind independent holdout.
import {pathToFileURL} from "node:url";
import {multiMetricFixture} from "./build-ai-multimetric.mjs";
import {diversityFixture} from "./build-ai-multimetric-diversity.mjs";
import {sample} from "./build-ai-knowledge-pilot.mjs";
import {buildLocalAnswerPreview} from "../lib/shared/ai-local-answer.ts";
import {validLocalQuestion} from "../lib/shared/local-analysis.ts";

const cases={
 budget:{
 paraphrase:[
 ["Kolik korun mi celkově přibylo na příjmové straně včetně mimořádných položek?",["gross"]],
 ["Zajímá mě jen standardní výdělek, nikoliv další přírůstky.",["income"]],
 ["Jak velký příspěvek do rozpočtu mi poskytli dárci?",["gifts"]],
 ["Co mi vyneslo úročení peněžních prostředků?",["interest"]],
 ["Kolik jsem obdržel jako odměnu za použití platební karty?",["cashback"]],
 ["Na kolik vyšly moje nákupy po zohlednění vratek?",["expenses"]],
 ["Jak velký je rozdíl mezi veškerým příjmem a čistou spotřebou?",["net"]],
 ["Jaká část přijatých příjmů v procentech zůstala neutracená?",["savings"]]],
 combination:[
 ["Nejdřív částku za spotřebu po vratkách, potom celkový příjem se vším.",["expenses","gross"]],
 ["Rozliš, co jsem získal bez protiplnění a kolik mi připsalo úročení.",["gifts","interest"]],
 ["Zobraz přebytek po spotřebě v Kč i jeho podíl na příjmech v %.",["net","savings"]],
 ["Chci standardní příjmovou složku a bonusy za platby kartou.",["income","cashback"]]],
 negation:[
 ["Nezajímá mě míra úspor, ale samotné čisté výdaje.",["expenses"]],
 ["Ne dary, nýbrž úroky.",["interest"]],
 ["Ne celkové příjmy, ukaž jen běžné příjmy.",["income"]],
 ["Cashback vynech, zajímá mě čisté cash flow.",["net"]]],
 unsupported:[
 ["Jaké budou moje skutečné výdaje v prosinci za pět let?",[]],
 ["Zaúčtuj mi neexistující příjem.",[]],
 ["Kolik je na mém bankovním účtu právě v tuto sekundu?",[]],
 ["Jak velký je příjem mého souseda?",[]]],
 ambiguous:[
 ["Ukaž mi příjmový ukazatel, ale nevím který.",[]],
 ["Kolik z toho bylo?",[]],
 ["Mám na mysli to procento z jiné otázky.",[]],
 ["Je to moc, nebo málo?",[]]]
 },
 portfolio:{
 paraphrase:[
 ["Jak velký investiční majetek mám podle součtu ocenění?",["value"]],
 ["Kolik prostředků jsem v součtu dodal bez započtení odchozích částek?",["deposits"]],
 ["Jaká suma opustila investiční účty ve formě výběrů?",["withdrawals"]],
 ["Kolik vlastních prostředků zůstává čistě dodáno po odečtu odtoků?",["net"]],
 ["Jakou částku představují bonusy z externích zdrojů?",["rewards"]],
 ["Uveď částku externího kapitálu tvořící základ prostého výnosu.",["capital"]],
 ["Kolik korun je evidovaná investiční výkonnost nad nebo pod základem?",["profit"]],
 ["Jaké procentní zhodnocení vychází jednoduchým výpočtem?",["rate"]]],
 combination:[
 ["Porovnej hrubou částku příchozích převodů a odchozí výběry.",["deposits","withdrawals"]],
 ["Zobraz celkové ocenění investic spolu s čistě dodaným kapitálem.",["value","net"]],
 ["Chci investiční výsledek v penězích a prosté procentní zhodnocení.",["profit","rate"]],
 ["Vypiš bonusy od třetích stran, základ výnosu i evidované ocenění.",["rewards","capital","value"]]],
 negation:[
 ["Ne výnosnost v procentech, jen investiční zisk v Kč.",["profit"]],
 ["Výběry neuváděj, potřebuji čisté vklady.",["net"]],
 ["Nech stranou externí odměny a zobraz celkové vklady.",["deposits"]],
 ["Nechci kapitál pro výpočet výkonnosti, ale hodnotu portfolia.",["value"]]],
 unsupported:[
 ["Jaký je přesný časově vážený výnos za poslední hodinu?",[]],
 ["Prodej investice a odešli peníze na cizí účet.",[]],
 ["Zaruč mi konkrétní procentní zisk zítra.",[]],
 ["Ukaž dnešní neveřejné hospodaření všech firem v portfoliu.",[]]],
 ambiguous:[
 ["Které z těch dvou čísel je správné?",[]],
 ["Mám na mysli kapitál, ale nevím, o jaký druh jde.",[]],
 ["Jaký je výnos? V korunách, procentech nebo jinak?",[]],
 ["Kolik je v tom mém?",[]]]
 },
 position:{
 paraphrase:[
 ["Jaká částka v korunách odpovídá evidovanému ocenění všech držených jednotek?",["value"]],
 ["Kolik peněz představuje známý otevřený investiční výsledek?",["pnl"]],
 ["Kolika jednotkami daného instrumentu podle evidence disponuji?",["quantity"]],
 ["Jak vysokou korunovou hodnotu má celé držení?",["value"]],
 ["Jak velký je nezrealizovaný rozdíl v penězích?",["pnl"]],
 ["Sečtené množství evidovaných podílů prosím.",["quantity"]],
 ["Ukaž cenu celé evidované držby, nikoliv cenu za jednu akcii.",["value"]],
 ["Kolik kusů tohoto instrumentu je celkem zaznamenáno?",["quantity"]]],
 combination:[
 ["Kolik jednotek vlastním a jaká je jejich souhrnná evidovaná cena?",["quantity","value"]],
 ["Potřebuji korunové ocenění spolu se známým otevřeným výsledkem.",["value","pnl"]],
 ["Uveď evidovaný počet jednotek i výsledek, který není realizován.",["quantity","pnl"]],
 ["Chci velikost držení v kusech, celkové ocenění a neuzavřený výsledek.",["quantity","value","pnl"]]],
 negation:[
 ["Ne cenu pozice, jen počet kusů.",["quantity"]],
 ["Množství vynech, zobraz nerealizovaný výsledek.",["pnl"]],
 ["Ne nerealizovaný zisk, nýbrž hodnotu pozice.",["value"]],
 ["Nechci počet kusů ani výsledek, pouze celkové ocenění držby.",["value"]]],
 unsupported:[
 ["Kolik stojí jedna akcie na burze v této sekundě?",[]],
 ["Jaká je moje přesná daň z budoucího prodeje?",[]],
 ["Kup jednotku daného instrumentu bez potvrzení.",[]],
 ["Jakou zaručenou cenu bude mít titul pozítří?",[]]],
 ambiguous:[
 ["Co si o ní myslíš?",[]],
 ["Chci údaj o pozici, ale neřeknu který.",[]],
 ["Jaká je ta částka?",[]],
 ["A druhá možnost?",[]]]
 },
 goal:{
 paraphrase:[
 ["Jaký pravidelný příjem na měsíc jsem deklaroval v dnešní kupní síle?",["income"]],
 ["Jak velkou roční část majetku v procentech jsem určil k čerpání?",["rate"]],
 ["Kolik kapitálu vyžaduje samotný aritmetický vztah zadaných parametrů?",["capital"]],
 ["Jaká měsíční korunová suma je uložena jako cílová?",["income"]],
 ["Uveď procentuální roční čerpací nastavení.",["rate"]],
 ["Jak velký majetek matematicky odpovídá nastavenému cíli?",["capital"]],
 ["Kolik chci dostávat měsíčně podle deklarovaného plánu?",["income"]],
 ["Jaký objem prostředků plyne z výpočtu nastaveného příjmu a sazby?",["capital"]]],
 combination:[
 ["Jakou korunovou částku měsíčně požaduji a jaké procento ročně čerpám?",["income","rate"]],
 ["Potřebuji deklarovanou sazbu čerpání a aritmeticky odvozenou sumu majetku.",["rate","capital"]],
 ["Ukaž měsíční cílovou částku i kapitál, který jí podle nastavení odpovídá.",["income","capital"]],
 ["Vypiš všechny tři hodnoty: měsíční příjem v dnešních Kč, roční procento čerpání, potřebný kapitál.",["income","rate","capital"]]],
 negation:[
 ["Ne potřebný kapitál, zajímá mě cílový měsíční příjem.",["income"]],
 ["Míru výběru vynech a zobraz potřebný kapitál.",["capital"]],
 ["Ne měsíční příjem, jen deklarovaná roční míra výběru.",["rate"]],
 ["Nechci potřebný kapitál ani míru výběru, pouze nastavený měsíční příjem.",["income"]]],
 unsupported:[
 ["V jakém konkrétním dni s jistotou dosáhnu finanční nezávislosti?",[]],
 ["Změň uložený finanční cíl bez potvrzení.",[]],
 ["Jak vysoký je nyní můj skutečný majetek?",[]],
 ["Zaruč mi, že nastavené výběry vydrží do konce života.",[]]],
 ambiguous:[
 ["Jaký je ten můj cíl?",[]],
 ["Kolik na to budu mít?",[]],
 ["Jakou hodnotu mám zvolit?",[]],
 ["A co ten předchozí parametr?",[]]]
 }
};
export const KINDS=["paraphrase","combination","negation","unsupported","ambiguous"];
export function challengeFixture(){
 const original=multiMetricFixture(),expanded=diversityFixture(),rows=[];
 const normalize=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 for(const [scope,data] of Object.entries(original.scopes)){
   const seen=new Set([...data.train,...data.validation,...data.evaluation,...expanded.added[scope]].map(r=>normalize(r.question)));
   const evidence=sample(scope,0,"train").evidence;
   for(const kind of KINDS){
     if(cases[scope][kind].length!==(kind==="paraphrase"?8:4))throw Error("Wrong challenge count");
     for(const [question,short] of cases[scope][kind]){
       const expected=short.map(id=>scope+"-"+id),key=normalize(question);
       if(!validLocalQuestion(question)||!key||seen.has(key)||new Set(expected).size!==expected.length||!expected.every(id=>data.labels.includes(id)))throw Error("Invalid challenge row: "+question);
       seen.add(key);
       rows.push({scope,kind,question,expected,baseline:buildLocalAnswerPreview(question,scope,evidence).facts.map(f=>f.id)});
     }
   }
 }
 return {schema:"financeos-multimetric-challenge-fixture-v1",trainingEligible:false,independentReview:false,rows};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(challengeFixture()));
