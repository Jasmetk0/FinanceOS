"""Matched Qwen development experiment: explicit evidence states versus plain facts.

Fresh synthetic cases. No FinanceOS reviewed corpus or holdout.
"""
import argparse
import hashlib
import json
import random

from finetune import parse_rows, sha
from evidence_transfer_pilot import run_experiment, INSTRUCTION

SCHEMA="financeos-evidence-contrast-v1"
ARMS=("plain","explicit-status")
FAMILIES=("balance","goal","position","missing")
SPLITS={"train":range(12),"validation":range(12,14),"evaluation":range(14,18)}


def case(split,family,index,explicit):
    # Fresh opaque IDs and values, distinct from all earlier evaluation fixtures.
    ids=["e-"+hashlib.sha256(f"contrast-v1:{split}:{family}:{index}:{r}".encode()).hexdigest()[:10] for r in range(4)]
    a,b,c,d=ids
    n=26719+index*731+FAMILIES.index(family)*113
    observed="doloženo"
    missing="nedoloženo"
    if family=="balance":
        facts=[(a,"Aktuální zůstatek",f"{n} Kč",observed),
               (b,"Původní vklad",f"{n+419} Kč",observed),
               (c,"Starý zůstatek",f"{n-257} Kč",observed),
               (d,"Budoucí příjem","není znám",missing)]
        answer=f"Aktuální zůstatek je {n} Kč."
        used,numbers=[a],[n]
        questions=("Jaký je aktuální zůstatek?","Kolik je na účtu nyní?")
        alternative="Jakou částku ukazuje aktuální stav účtu, nikoli dřívější výpis?"
    elif family=="goal":
        gap=n-931
        target=n+8427
        facts=[(a,"Cílová částka",f"{target} Kč",observed),
               (b,"Chybějící částka",f"{gap} Kč",observed),
               (c,"Naspořeno",f"{target-gap} Kč",observed),
               (d,"Budoucí vklad","není znám",missing)]
        answer=f"Cíl je {target} Kč a chybí {gap} Kč."
        used,numbers=[a,b],[target,gap]
        questions=("Jaký je cíl a kolik chybí?","Uveď cílovou a chybějící částku.")
        alternative="Jak vysoko míří plán a kolik peněz do něj ještě schází?"
    elif family=="position":
        pnl=-(n//13) if index%2 else n//13
        facts=[(a,"Současná hodnota pozice",f"{n} Kč",observed),
               (b,"Nerealizovaný výsledek",f"{pnl} Kč",observed),
               (c,"Vklad na účet",f"{n+1231} Kč",observed),
               (d,"Budoucí prodejní cena","není známa",missing)]
        answer=f"Hodnota pozice je {n} Kč, nerealizovaný výsledek {pnl} Kč."
        used,numbers=[a,b],[n,pnl]
        questions=("Jaká je hodnota a nerealizovaný výsledek pozice?","Uveď hodnotu pozice i výsledek bez prodeje.")
        alternative="Shrň cenu celé investice a dosud nerealizovaný zisk nebo ztrátu."
    else:
        # Contrast: both known and unknown total occur in this same family;
        # price and cash flow cannot serve as proxies for a missing total.
        known=index%2==0
        facts=[(a,"Cena jednoho kusu",f"{n} Kč",observed),
               (b,"Celková hodnota pozice",f"{n*3} Kč" if known else "není doložena",observed if known else missing),
               (c,"Počet kusů","3" if known else "není doložen",observed if known else missing),
               (d,"Vklad na účet",f"{n+1877} Kč",observed)]
        if known:
            answer=f"Celková hodnota pozice je {n*3} Kč."
            used,numbers=[b],[n*3]
        else:
            answer="Celkovou hodnotu pozice nelze určit, počet kusů není doložen."
            used,numbers=[b,c],[]
        questions=("Jaká je celková hodnota pozice?","Kolik stojí všechny držené kusy dohromady?")
        alternative="Je doložena cena celé investice, a pokud ano, jaká?"
    random.Random(f"contrast-v1:{split}:{family}:{index}").shuffle(facts)
    question=alternative if split=="evaluation" else questions[index%2]
    # Status is always derivable from the text; explicit arm adds redundant
    # state markers only, not a relevance label or answer hint.
    def render(fact):
        k,label,value,status=fact
        marker=f" | stav={status}" if explicit else ""
        return f"[{k}] {label}: {value}{marker}"
    prompt=INSTRUCTION+"\nPodklady:\n"+"\n".join(render(f) for f in facts)+"\nOtázka: "+question
    expected={"summary":answer,"evidenceIds":used}
    return {"messages":[{"role":"user","content":prompt},{"role":"assistant","content":json.dumps(expected,ensure_ascii=False)}]}, {"family":family,"allowedIds":ids,"expectedNumbers":numbers,"missingValue":family=="missing" and index%2==1}


def corpus(arm):
    if arm not in ARMS:
        raise ValueError("Invalid arm")
    manifest={"schema":"financeos-evidence-contrast-fixture-v1","syntheticOnly":True}
    rows,meta={},{}
    for split,indexes in SPLITS.items():
        # Both arms have identical explicitly marked evaluation inputs.
        explicit=arm=="explicit-status" if split=="train" else True
        pairs=[case(split,f,i,explicit) for i in indexes for f in FAMILIES]
        rows[split],meta[split]=[p[0] for p in pairs],[p[1] for p in pairs]
        raw="".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows[split]).encode("utf-8")
        manifest[split]={"count":len(rows[split]),"sha256":sha(raw)}
        rows[split]=parse_rows(raw,manifest[split])
    return manifest,rows,meta


def contrast_totals(observations):
    missing=[r for r in observations if r["missingValue"]]
    known=[r for r in observations if r["family"]=="missing" and not r["missingValue"]]
    if len(missing)!=2 or len(known)!=2:
        raise ValueError("Wrong missing-value split")
    return {mode:{"missingExact":sum(r[mode]["exactExpected"] for r in missing),
                  "knownExact":sum(r[mode]["exactExpected"] for r in known),
                  "missingNumeric":sum(r[mode]["numericMatch"] for r in missing),
                  "missingEvidence":sum(r[mode]["exactEvidence"] for r in missing)}
            for mode in ("base","adapter")}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--output",required=True)
    parser.add_argument("--arm",choices=ARMS,required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    result=run_experiment(args.model,args.output,"qwen25",corpus_fn=lambda:corpus(args.arm),schema=SCHEMA)
    result["arm"]=args.arm
    result["contrastTotals"]=contrast_totals(result["observations"])
    result["limitations"]=["Single-seed matched Qwen experiment; only redundant status labels vary in training.",
                           "Known and unavailable totals share a question family; evaluation is identical in both arms.",
                           "Lexical metrics cannot certify semantic correctness or safe missing-value behavior.",
                           "No reviewed corpus, independent holdout, selection or deployment."]
    print(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
