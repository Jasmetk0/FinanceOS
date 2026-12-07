import {validLocalQuestion,type LocalAnalysisQuestion} from "./local-analysis.ts";
type TopicHint={topic:LocalAnalysisQuestion;reason:string};
type TopicRule=TopicHint&{patterns:readonly RegExp[]};
/** Local suggestions, not a language model, permissions decision, or query plan.
 * Require explicit language signals. Multiple scopes remain separate choices.
 * Match Czech text without diacritics on complete word/stem boundaries. */
const rules:readonly TopicRule[]=[
 {topic:"goal-optimization",reason:"Potřebný vklad k uloženému finančnímu cíli",patterns:[/\b(?:potrebn\w* (?:mesicn\w* )?vklad\w*|kolik (?:musim|mam|potrebuji) (?:mesicne )?(?:vkladat|investovat|odkladat))\b/,/\b(?:dosahn\w*|spln\w*)\b.*\b(?:ulozen\w* cil\w*|cilov\w* vek\w*)\b/]},
 {topic:"goal",reason:"Uložený finanční cíl a cílový věk",patterns:[/\b(?:ulozen\w* (?:financn\w* )?cil\w*|cilov\w* vek\w*|muj financni cil|meho financniho cile|nastaven\w* financn\w* cil\w*)\b/]},
 {topic:"history",reason:"Historická ocenění a poklesy portfolia",patterns:[/\b(?:ath|drawdown|historick\w* maxim\w*|nejvetsi propad\w*|nejvetsi pokles\w*|historick\w* hodnot\w*|historick\w* vyvoj\w*|od maxima|pod maximem)\b/]},
 {topic:"trades",reason:"Evidované nákupy a prodeje konkrétního aktiva",patterns:[/\b(?:histor\w* obchod\w*|histor\w* nakup\w*|histor\w* prodej\w*|objem\w* nakup\w*|objem\w* prodej\w*|kolik jsem (?:nakoupil\w*|prodal\w*|koupil\w*))\b/,/\b(?:nakup\w*|prodej\w*)\b.*\b(?:ticker\w*|konkretn\w* aktiv\w*)\b/]},
 {topic:"position",reason:"Evidovaná hodnota a výsledek konkrétní pozice",patterns:[/\b(?:moje pozic\w*|me pozic\w*|mou pozic\w*|moji pozic\w*|konkretn\w* pozic\w*|nerealizovan\w* (?:zisk\w*|ztrat\w*|vysledek\w*)|hodnot\w* (?:te|teto|jedne) pozic\w*)\b/,/\b(?:hodnot\w*|mnozstv\w*|pozic\w*)\b.*\bticker\w*\b/]},

 {topic:"simulation",reason:"Budoucí kapitál nebo hypotetický scénář",patterns:[/\b(?:fire|simulac\w*|hypotetick\w*|slozene uroceni|budu mit|budouci kapital|financni nezavislost)\b/,/\b(?:za \d+ (?:let|roky|roku|mesicu)|v \d+ letech|do \d+ let)\b/,/\b(?:cilov\w* kapital|mira vyberu)\b/]},
 {topic:"income",reason:"Dividendy, investiční úroky nebo srážková daň",patterns:[/\b(?:dividend\w*|urok\w*|srazkov\w* dan\w*|pasivn\w* prijem|pasivn\w* prijmy)\b/]},
 {topic:"budget",reason:"Evidované příjmy, výdaje nebo peněžní toky",patterns:[/\b(?:rozpoc\w*|vydaj\w*|utrat\w*|cash flow|cashflow|penezni tok\w*|usetri\w*|uspor\w* v kc)\b/,/\b(?:kolik|soucet|celkem)\b.*\b(?:prijem|prijmy|prijmu)\b/]},
 {topic:"savings",reason:"Procentuální míra úspor",patterns:[/\b(?:mir\w* uspor|procent\w* uspor|kolik procent usetr\w*|uspor\w* v procentech)\b/]},
 {topic:"portfolio",reason:"Evidovaná hodnota investic, kapitál nebo výnos",patterns:[/\b(?:hodnot\w* (?:investic\w*|portfoli\w*)|cist\w* vklad\w*|vlozen\w* kapital|investicn\w* (?:zisk\w*|ztrat\w*)|jednoduch\w* vynosnost|vklad\w*|vyber\w* z (?:portfolia|investic))\b/,/\b(?:vydelal\w*|prodelal\w*)\b.*\b(?:investic\w*|investov\w*)\b/]},
 {topic:"risk",reason:"Koncentrace evidovaných pozic",patterns:[/\b(?:koncentr\w*|diverzifik\w*|nejvetsi pozic\w*|podil nejvetsi\w*)\b/]},
 {topic:"performance",reason:"Úplnost podkladů pro výkonnost",patterns:[/\b(?:uplnost\w* vykonnost\w*|vykonnost\w* podlozen\w*|podklad\w* vykonnost\w*|xirr)\b/]},
 {topic:"data",reason:"Aktuálnost nebo kvalita finančních dat",patterns:[/\b(?:aktualnost\w*|zastaral\w*|sesouhlas\w*|synchronizac\w*|kvalit\w* dat\w*|chybejici dat\w*|neupln\w* evidenc\w*)\b/]}
];
export function suggestAiTopics(question:unknown):TopicHint[]{
 if(!validLocalQuestion(question))return [];
 const text=question.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 return rules.filter(rule=>rule.patterns.some(p=>p.test(text))).map(({topic,reason})=>({topic,reason}));
}
