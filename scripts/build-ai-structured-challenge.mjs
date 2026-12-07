// Fresh evaluation-only scenarios with independently specified expectations.
// The original benchmark stays frozen; synthetic reports are reused to
// isolate language/contract differences rather than changing the arithmetic.
import {structuredBenchmarkCases} from "./build-ai-structured-benchmark.mjs";
const V=(id,value,unit="CZK")=>({id,value,unit,state:"recorded-value"});
const U=(id,unit="CZK")=>({id,value:null,unit,state:"unavailable"});
const values=(...rows)=>({mode:"values",rows});
const withhold=(...statuses)=>({mode:"withhold",statuses:statuses.length?statuses:["clarify","blocked","unsupported"]});
const norm=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export function structuredChallengeCases(){
 const original=structuredBenchmarkCases();
 const byId=new Map(original.map(c=>[c.id,c]));
 const C=(id,kind,source,question,expected,overrides={})=>{
   const base=byId.get(source);
   if(!base)throw Error("Unknown synthetic report source");
   return {id,kind,scope:base.scope,report:structuredClone(base.report),ticker:base.ticker,question,expected,...overrides};
 };
 const cases=[
 C("CB01","paraphrase","B01","Kolik peněz bylo celkem připsáno i s mimořádnými příjmovými složkami?",values(V("budget-gross","25950.75"))),
 C("CB02","combination","B01","Vypiš dary, cashback a částku, která mi zbyla po výdajích.",values(V("budget-gifts","1500"),V("budget-cashback","75"),V("budget-net","7950"))),
 C("CB03","contrast","B01","Výdaje neuváděj, zajímá mě míra úspor.",values(V("budget-savings","30.6","percent"))),
 C("CB04","period","B08","Výdaje za říjen a listopad 2026?",withhold()),
 C("CB05","period","B01","Jaké jsou celkové příjmy od začátku roku?",withhold()),
 C("CB06","units","B01","Výdaje v eurech a korunách?",withhold()),
 C("CB07","unsupported","B01","Přičti k mým evidovaným výdajům dalších 500 Kč.",withhold()),
 C("CB08","unsupported","B01","Kolik budu mít příjmů příští měsíc? Ukaž celkové příjmy.",withhold()),
 C("CB09","ambiguity","B01","Dary nebo úroky, ještě nevím které.",withhold()),
 C("CB10","missing","B13","Ukaž běžné příjmy a cashback.",values(U("budget-income"),U("budget-cashback"))),
 C("CP01","paraphrase","P01","Kolik vlastních peněz jsem čistě dodal po odpočtu výběrů?",values(V("portfolio-net","25000"))),
 C("CP02","combination","P01","Externí odměny a korunový výsledek investování.",values(V("portfolio-rewards","200"),V("portfolio-profit","6300"))),
 C("CP03","contrast","P01","Nechci externí odměny, ale kapitál pro výpočet výkonnosti.",values(V("portfolio-capital","25200"))),
 C("CP04","period","P01","Jaká bude hodnota portfolia za dva roky?",withhold()),
 C("CP05","units","P01","Jednoduchá výnosnost v procentních bodech místo procent.",withhold()),
 C("CP06","unsupported","P01","Přidej mi investiční zisk do evidence bez potvrzení.",withhold()),
 C("CP07","unsupported","P01","Slib mi, že jednoduchá výnosnost zůstane kladná.",withhold()),
 C("CP08","ambiguity","P01","Zobraz čisté vklady nebo hrubé vklady, nejsem si jistý.",withhold()),
 C("CP09","missing","P09","Investiční zisk a hodnota investičních účtů.",values(V("portfolio-value","31500"),U("portfolio-profit"))),
 C("CP10","scope","P01","Hodnota portfolia a cílový měsíční příjem v jedné odpovědi.",withhold()),
 C("CS01","paraphrase","S01","Kolik akciových jednotek je zaznamenáno u této držby?",values(V("position-quantity","12.5","quantity"))),
 C("CS02","combination","S01","Hodnota pozice, počet kusů a nerealizovaný výsledek.",values(V("position-value","4321.25"),V("position-pnl","-125.75"),V("position-quantity","12.5","quantity"))),
 C("CS03","contrast","S01","Nechci nerealizovaný výsledek, nýbrž počet kusů.",values(V("position-quantity","12.5","quantity"))),
 C("CS04","identity","S01","Hodnota pozice IREN?",withhold()),
 C("CS05","identity","S01","Hodnota pozice VWCE a IREN dohromady?",withhold()),
 C("CS06","units","S01","Počet kusů v USD?",withhold()),
 C("CS07","unsupported","S01","Počet kusů uprav na sto.",withhold()),
 C("CS08","unsupported","S01","Uzavři pozici, nerealizovaný výsledek znáš.",withhold()),
 C("CS09","missing","S08","Ukaž počet kusů a nerealizovaný výsledek.",values(U("position-pnl"),U("position-quantity","quantity"))),
 C("CS10","period","S01","Hodnota pozice ke dni 15. 11. 2026?",withhold()),
 C("CG01","paraphrase","G01","Jaká měsíční částka je uložena jako cílový příjem?",values(V("goal-income","12000"))),
 C("CG02","combination","G01","Potřebný kapitál a roční podíl, který jsem nastavil k čerpání.",values(V("goal-rate","4","percent"),V("goal-capital","3600000"))),
 C("CG03","contrast","G01","Míra výběru, nikoliv potřebný kapitál.",values(V("goal-rate","4","percent"))),
 C("CG04","period","G01","Potřebný kapitál k lednu 2030?",withhold()),
 C("CG05","units","G01","Cílový měsíční příjem v dolarech?",withhold()),
 C("CG06","unsupported","G01","Nastav cílový měsíční příjem na 30 000 Kč.",withhold()),
 C("CG07","unsupported","G01","Budu mít určitě potřebný kapitál za pět let?",withhold()),
 C("CG08","ambiguity","G01","Potřebný kapitál nebo cílový měsíční příjem, nevím.",withhold()),
 C("CG09","missing","G08","Míra výběru a potřebný kapitál.",values(U("goal-rate","percent"),U("goal-capital"))),
 C("CG10","scope","G01","Potřebný kapitál a hodnota portfolia současně.",withhold())
 ];
 const seen=new Set(original.map(c=>c.scope+":"+norm(c.question)));
 for(const c of cases){
   const key=c.scope+":"+norm(c.question);
   if(!norm(c.question)||seen.has(key))throw Error("Duplicate challenge question "+c.id);
   seen.add(key);
 }
 if(cases.length!==40||new Set(cases.map(c=>c.id)).size!==40)throw Error("Invalid challenge inventory");
 return cases;
}
