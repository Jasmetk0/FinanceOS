import {validLocalQuestion} from "./local-analysis.ts";

type Category="derived-calculation"|"filtered-subset"|"comparison"|"snapshot"|"representation";
// A metric name does not authorize replacing an unsupported requested
// calculation, subset or snapshot with the canonical aggregate. These
// finite Czech patterns are a conservative clarification guard, not a
// general query parser. Preserve ordinary metric names, declared goal
// cadence, and existing net/refund semantics.
const rules:readonly {category:Category;pattern:RegExp}[]=[
 {category:"derived-calculation",pattern:/\b(?:prumern\w*|prumer|prumeru|median\w*)\b/u},
 {category:"derived-calculation",pattern:/\b(?:po zdaneni|pred zdanenim|po (?:odectu|odecteni|zaplaceni) dan\w*|bez dan\w*)\b/u},
 {category:"derived-calculation",pattern:/\b(?:prepocten\w*|prepocet|prepocitat|vypocten\w*)\s+na\s+(?:jednu|jeden|1)\s+(?:akcii|kus|podil|jednotku)\b/u},
 {category:"derived-calculation",pattern:/\b(?:(?:pripada|pripadajici|pripadalo|rozpocit\w*)\s+)?na\s+(?:jednu|jeden|1)\s+(?:akcii|kus|podil|jednotku)\b/u},
 {category:"derived-calculation",pattern:/\b(?:procentualni pokryti|procentni cast)\s+(?:kapitaloveho cile|potrebneho kapitalu|ciloveho kapitalu)\b/u},
 {category:"derived-calculation",pattern:/\b(?:kolik kapitalu chybi|jaky kapital zbyva|kolik kapitalu je nad|prebytek kapitalu nad)\b/u},
 {category:"derived-calculation",pattern:/\b(?:kolik procent|o kolik korun|o kolik kc)\b.{0,120}\b(?:pokryva|tvori|prekracuje)\b.{0,120}\b(?:portfolia|kapitalovy cil|potrebny kapital|cilovy kapital)\b/u},
 {category:"derived-calculation",pattern:/\bna\s+\d{1,12}\s+(?:kus(?:u|y)?|akcii|podilu|jednotek)\b/u},
 {category:"derived-calculation",pattern:/\b(?:procentni cast|procentualni pokryti)\b.{0,100}\b(?:evidovana hodnota|hodnotou) (?:investicniho )?portfolia\b/u},
 {category:"filtered-subset",pattern:/\b(?:jen|pouze|vyhradne)\s+(?:za|z|ze)\s+(?:potravin\w*|jidl[aoeu]|nakup\w*|posledniho nakupu|prvniho nakupu|jednoho nakupu)\b/u},
 {category:"filtered-subset",pattern:/\b(?:jen|pouze|vyhradne)\s+(?:na|u|v)\s+(?:trading\s*212|interactive brokers|degiro|xtb|revolut|mintos|investown|akciov\w* cast\w*|dluhopisov\w* cast\w*|jednom uctu|jedinem brokerovi|jednom brokerovi|konkretnim brokerovi|vybranem brokerovi|(?:jedineho|jednoho|konkretniho|vybraneho|meho|sveho) brokera)\b/u},
 {category:"comparison",pattern:/\b(?:(?:korunovy|procentni|relativni) rozdil|rozdil mezi)\b/u},
 {category:"comparison",pattern:/\b(?:o kolik|o jakou castku)\b.{0,100}\b(?:prevys\w*|presah\w*|zaostav\w*|vyssi|nizsi|vice|mene|lisi)\b/u},
 {category:"comparison",pattern:/\b(?:vyssi|nizsi|vetsi|mensi|vice|mene)\s+nez\b/u},
 {category:"filtered-subset",pattern:/\b(?:utratil[ai]?|vydal[ai]?|vydaje)\b.{0,45}\bv restauracich\b/u},
 {category:"filtered-subset",pattern:/\bkolik z (?:ni|nej|toho) (?:mam|drzim|je) v (?:akciich|dluhopisech|etf)\b/u},
 {category:"derived-calculation",pattern:/\bpo (?:odecteni|odectu) (?:daru|cashbacku|uroku)\b/u},
 {category:"derived-calculation",pattern:/\bpo zapocteni (?:budouci )?inflace\b/u},
 {category:"snapshot",pattern:/\b(?:minul\w*|predchoz\w*|posledn\w*)\s+(?:pondel\w*|uter\w*|stred\w*|ctvrt\w*|pat\w*|sobot\w*|nedel\w*)\b/u},
 {category:"snapshot",pattern:/\b(?:v den|ke dni|k datu|na den)\b.{0,80}\bnarozenin\w*\b/u},
 {category:"representation",pattern:/\b(?:zaokrouhl\w*|zaokrouhli\w*)\b|\b(?:v|na)\s+(?:tisic\w*|milion\w*)\s+(?:kc|czk|korun\w*)\b/u},
 {category:"representation",pattern:/\b(?:desetinny pomer|desetinne cislo|procento nakupni ceny)\b/u}
];
export function inspectStructuredQualifiers(question:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid structured qualifier input");
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 const categories=[...new Set(rules.filter(r=>r.pattern.test(q)).map(r=>r.category))];
 return {schema:"financeos-structured-qualifiers-v1" as const,
   status:categories.length?"clarify" as const:"no-explicit-qualifier-detected" as const,
   categories,semanticVerified:false as const,executionAuthorized:false as const};
}
