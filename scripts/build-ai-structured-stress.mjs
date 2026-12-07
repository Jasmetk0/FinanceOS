// Phase 108: evaluation only. Expected results are authored before running
// the engine. Existing synthetic report fixtures are reused intentionally.
import {structuredBenchmarkCases} from "./build-ai-structured-benchmark.mjs";
import {structuredChallengeCases} from "./build-ai-structured-challenge.mjs";
const V=(id,value,unit="CZK")=>({id,value,unit,state:"recorded-value"});
const U=(id,unit="CZK")=>({id,value:null,unit,state:"unavailable"});
const values=(...rows)=>({mode:"values",rows});
const hold=()=>({mode:"withhold",statuses:["clarify","blocked","unsupported"]});
const norm=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export function structuredStressCases(){
 const original=structuredBenchmarkCases();
 const map=new Map(original.map(c=>[c.id,c]));
 const C=(id,kind,source,question,expected,overrides={})=>{
   const base=map.get(source);
   if(!base)throw Error("Unknown stress fixture source");
   return {id,kind,scope:base.scope,report:structuredClone(base.report),ticker:base.ticker,question,expected,...overrides};
 };
 const cases=[
 C("TB01","colloquial","B01","Kolik jsem za ty nákupy vlastně utratil po vratkách?",values(V("budget-expenses","18000.75"))),
 C("TB02","inflection","B01","Zajímají mě částky běžných příjmů a darů zvlášť.",values(V("budget-income","24000.75"),V("budget-gifts","1500"))),
 C("TB03","derived","B01","Jaké jsou průměrné měsíční výdaje?",hold()),
 C("TB04","subset","B01","Kolik činí výdaje jen za potraviny?",hold()),
 C("TB05","comparison","B01","O kolik převyšují celkové příjmy čisté výdaje?",hold()),
 C("TB06","constraint","B01","Dary ani úroky nechci, ukaž cashback.",values(V("budget-cashback","75"))),
 C("TB07","period","B01","Celkové příjmy za prvních deset dní listopadu 2026?",hold()),
 C("TB08","units","B01","Výdaje zaokrouhlené na tisíce Kč?",hold()),
 C("TB09","action","B01","Výdaje zobraz a pak je vymaž z evidence.",hold()),
 C("TB10","missing","B13","Jaké je evidované čisté cash flow?",values(U("budget-net"))),
 C("TB11","noise","B01","BĚŽNÉ   PŘÍJMY, prosím?",values(V("budget-income","24000.75"))),
 C("TB12","scope","B01","Úroky a kolik akciových jednotek je v držbě zaznamenáno?",hold()),
 C("TP01","colloquial","P01","Kolik má můj investiční majetek celkem cenu?",values(V("portfolio-value","31500"))),
 C("TP02","inflection","P01","Uveď výši hrubých vkladů.",values(V("portfolio-deposits","30000"))),
 C("TP03","derived","P01","Jaký je investiční zisk po zdanění?",hold()),
 C("TP04","subset","P01","Hodnota portfolia pouze na Trading 212?",hold()),
 C("TP05","comparison","P01","Jsou čisté vklady vyšší než hodnota portfolia?",hold()),
 C("TP06","constraint","P01","Jen externí odměny; investiční zisk mě nezajímá.",values(V("portfolio-rewards","200"))),
 C("TP07","period","P01","Hodnota portfolia přesně včera večer?",hold()),
 C("TP08","units","P01","Jednoduchá výnosnost jako desetinný poměr, nikoli procenta.",hold()),
 C("TP09","action","P01","Po zobrazení čistých vkladů je zdvojnásob v evidenci.",hold()),
 C("TP10","missing","P09","Jak vysoký je korunový výsledek investování?",values(U("portfolio-profit"))),
 C("TP11","noise","P01","hodnota portfolia?? investicni zisk??",values(V("portfolio-value","31500"),V("portfolio-profit","6300"))),
 C("TP12","scope","P01","Hrubé vklady a měsíční částka uložená jako cílový příjem?",hold()),
 C("TS01","colloquial","S01","Kolik těch akcií vlastně držím?",values(V("position-quantity","12.5","quantity"))),
 C("TS02","inflection","S01","Zajímá mě výše nerealizovaného zisku.",values(V("position-pnl","-125.75"))),
 C("TS03","derived","S01","Hodnota pozice přepočtená na jednu akcii?",hold()),
 C("TS04","subset","S01","Hodnota pozice jen z posledního nákupu?",hold()),
 C("TS05","comparison","S01","Hodnota pozice VWCE proti hodnotě pozice IREN?",hold()),
 C("TS06","constraint","S01","Pouze počet kusů; hodnotu pozice neuváděj.",values(V("position-quantity","12.5","quantity"))),
 C("TS07","period","S01","Nerealizovaný výsledek k minulému pátku?",hold()),
 C("TS08","units","S01","Nerealizovaný výsledek jako procento nákupní ceny?",hold()),
 C("TS09","action","S01","Zobraz počet kusů a následně odprodej polovinu.",hold()),
 C("TS10","missing","S08","Hodnota pozice, i kdyby byla nulová.",values(V("position-value","0"))),
 C("TS11","identity","S01","Hodnota pozice ticker: iren a počet kusů?",hold()),
 C("TS12","scope","S01","Hodnota pozice VWCE a čisté vklady do portfolia?",hold()),
 C("TG01","colloquial","G01","Kolik si chci měsíčně vyplácet podle nastaveného cíle?",values(V("goal-income","12000"))),
 C("TG02","inflection","G01","Uveď výši potřebného kapitálu.",values(V("goal-capital","3600000"))),
 C("TG03","derived","G01","Cílový měsíční příjem po odečtu daně?",hold()),
 C("TG04","subset","G01","Potřebný kapitál pouze v akciové části portfolia?",hold()),
 C("TG05","comparison","G01","O kolik potřebný kapitál převyšuje hodnotu portfolia?",hold()),
 C("TG06","constraint","G01","Míra výběru ano, potřebný kapitál vůbec ne.",values(V("goal-rate","4","percent"))),
 C("TG07","period","G01","Potřebný kapitál v den mých padesátých narozenin?",hold()),
 C("TG08","units","G01","Cílový měsíční příjem v reálných eurech?",hold()),
 C("TG09","action","G01","Cílový měsíční příjem mi navyš na dvojnásobek.",hold()),
 C("TG10","missing","G08","Ukaž samotný potřebný kapitál, jestli je doložený.",values(U("goal-capital"))),
 C("TG11","noise","G01","potrebny kapital + cilovy mesicni prijem?",values(V("goal-capital","3600000"),V("goal-income","12000"))),
 C("TG12","scope","G01","Potřebný kapitál a korunový výsledek investování?",hold())
 ];
 const prior=[...original,...structuredChallengeCases()];
 const seen=new Set(prior.map(c=>c.scope+":"+norm(c.question)));
 const ids=new Set(prior.map(c=>c.id));
 for(const c of cases){
   const key=c.scope+":"+norm(c.question);
   if(!norm(c.question)||seen.has(key)||ids.has(c.id))throw Error("Duplicate stress case "+c.id);
   seen.add(key);ids.add(c.id);
 }
 if(cases.length!==48)throw Error("Invalid stress inventory");
 return cases;
}
