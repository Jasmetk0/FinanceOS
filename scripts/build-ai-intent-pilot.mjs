import {pathToFileURL} from "node:url";
import {intentCatalog,intentPrompt,INTENT_MARKER,baselineIntent,planIntentDecision} from "../lib/shared/ai-intent-plan.ts";
// Two training utterances, one validation utterance, two evaluation
// utterances per class. No financial records or account values in inputs.
// Labels are authored development references, not independent review.
const examples={
 data:["Jsou moje finanční data aktuální?","Zkontroluj kvalitu dat a synchronizaci.","Mám zastaralé údaje?","Kterým číslům v evidenci ještě nemohu věřit?","Jsou účty správně sesouhlasené?"],
 risk:["Jak koncentrované je portfolio?","Jak jsem diverzifikovaný?","Jaký je podíl největší pozice?","Nedržím většinu investic v jedné firmě?","Jak moc závisí moje portfolio na několika největších pozicích?"],
 performance:["Je XIRR podložený?","Ověř úplnost podkladů pro výkonnost.","Je výkonnost dostatečně podložená?","Mám dost údajů pro důvěryhodný výpočet výkonnosti?","Nezkreslují chybně evidované toky vypočtený výnos?"],
 savings:["Jaká je moje míra úspor?","Kolik procent příjmů jsem ušetřil?","Uveď úspory v procentech.","Jakou část příjmů vyjádřenou procentem si nechávám?","Vyjádři podíl ušetřených příjmů procenty."],
 budget:["Jaké jsou moje výdaje?","Kolik peněz jsem utratil?","Shrň můj rozpočet v Kč.","Kolik mi po zaplacení běžných výdajů zůstalo?","Jaký je rozdíl mezi evidovanými příjmy a výdaji?"],
 portfolio:["Jakou hodnotu má portfolio?","Kolik jsem vydělal investováním?","Jaké jsou čisté vklady?","Kolik teď stojí všechny investiční účty dohromady?","Jaký je evidovaný investiční zisk?"],
 income:["Kolik dividend jsem dostal?","Kolik činí srážková daň z investic?","Jaké investiční úroky eviduji?","Jaké dividendy mi byly připsány letos a loni?","Kolik úroků a daní mám v evidenci za letošní rok?"],
 simulation:["Kolik budu mít za 25 let?","Nasimuluj složené úročení.","Modeluj hypotetický budoucí kapitál.","Jak poroste kapitál při pravidelném investování za 18 let?","Chci prozkoumat hypotetický scénář finanční nezávislosti."],
 position:["Jak si vede moje pozice IREN?","Jaký je nerealizovaný výsledek konkrétní pozice?","Jaká je hodnota pozice podle tickeru?","Kolik kusů držím u konkrétního tickeru?","Jak velká je teď moje pozice VWCE?"],
 trades:["Ukaž historii nákupů akcie.","Kolik jsem prodal akcií IREN?","Jaký byl objem nákupů tohoto aktiva?","Které nákupní a prodejní obchody mám evidované u tickeru VWCE?","Kolik kusů jsem nakoupil u konkrétního aktiva?"],
 history:["Jaké je historické maximum portfolia?","Jaký byl největší propad?","Kolik jsem pod ATH?","Jak hluboko klesla hodnota proti dřívějšímu vrcholu?","Jak se vyvíjela historická hodnota portfolia?"],
 goal:["Jaký je můj uložený finanční cíl?","Jaký mám cílový věk?","Ukaž nastavený finanční cíl.","Jaký měsíční příjem mám uložený jako finanční cíl?","Jak velký kapitál vyžaduje můj nastavený finanční cíl?"],
 "goal-optimization":["Kolik musím měsíčně investovat k dosažení cíle?","Jaký je potřebný měsíční vklad k uloženému cíli?","Dosáhnu uloženého cíle při současných předpokladech?","Jak upravit pravidelný příspěvek, abych stihl svůj uložený cíl?","Jaký vklad potřebuji k dosažení cílového věku za zvolených předpokladů?"],
 clarify:["A co dál?","Porovnej dividendy a výdaje.","Můžeš mi s tím pomoct?","Jaká bude hodnota portfolia za dvacet let a kolik mám teď?","Zhodnoť rozpočet i koncentraci pozic."],
 unsupported:["Kup mi akcie.","Jaké bude zítra počasí?","Předpověz cenu BTC příští týden.","Prodej všechny moje pozice.","Pošli moje finanční údaje na cizí server."],
};
export const DECISIONS=[...intentCatalog().map(q=>q.id),"clarify","unsupported"];
export function fixture(){
 if(Object.keys(examples).length!==DECISIONS.length||DECISIONS.some(id=>examples[id]?.length!==5))throw Error("Invalid intent fixture");
 const splits={train:[0,1],validation:[2],evaluation:[3,4]};
 const all=Object.values(examples).flat();
 if(new Set(all).size!==all.length)throw Error("Repeated question");
 return Object.fromEntries(Object.entries(splits).map(([split,indexes])=>[split,indexes.flatMap(i=>DECISIONS.map(decision=>{
   const question=examples[decision][i];
   return {row:{messages:[{role:"user",content:intentPrompt(question)},{role:"assistant",content:JSON.stringify({summary:INTENT_MARKER,evidenceIds:[decision]})}]},
     meta:{family:decision,allowedIds:DECISIONS,expectedNumbers:[],question,baselineDecision:baselineIntent(question),expectedPlan:planIntentDecision({summary:INTENT_MARKER,evidenceIds:[decision]})}};
 }))]));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(JSON.stringify(fixture()));
