"""Matched layout-diversity ablation on the small pinned SmolLM2 checkpoint.

Both arms have identical facts, target responses, sample count and hyperparameters.
Only training input layout varies. Evaluation contains paired counterfactuals.
"""
import argparse
import hashlib
import json
import random

from finetune import parse_rows, sha
from evidence_transfer_pilot import FAMILIES, INSTRUCTION, run_experiment

SCHEMA = "financeos-layout-ablation-v1"
ARMS = ("single-layout", "mixed-layout")


def ids_for(split, family, index, twin):
    # Deterministic opaque IDs, not semantic role labels or mutable process RNG.
    def key(role):
        raw=f"layout-v1:{split}:{family}:{index}:{twin}:{role}".encode()
        return "p-"+hashlib.sha256(raw).hexdigest()[:8]
    return [key(role) for role in range(3)]


def case(split, family, index, twin=0, layout=0):
    # Different numeric region from earlier pilots, with deterministic variation.
    n=10021+index*397+FAMILIES.index(family)*113
    a,b,c=ids_for(split,family,index,twin)
    if family=="balance":
        facts=[(a,f"Zůstatek na účtu: {n} Kč."),(b,f"Vklady celkem: {n+933} Kč."),(c,"Výpis je uzavřen.")]
        summary=f"Zůstatek na účtu je {n} Kč."
        used,numbers=[a],[n]
        question="Jaký je zůstatek na účtu?"
        alternate="Jakou částku nyní eviduje účet?"
    elif family=="goal":
        target=n+7873
        gap=n-200
        facts=[(a,f"Cílová částka: {target} Kč."),(b,f"Chybí do cíle: {gap} Kč."),(c,f"Naspořeno: {target-gap} Kč.")]
        summary=f"Cíl je {target} Kč a chybí {gap} Kč."
        used,numbers=[a,b],[target,gap]
        question="Jaká je cílová částka a kolik chybí?"
        alternate="Popiš plánovanou sumu i částku, která ještě zbývá."
    elif family=="position":
        pnl=-(n//11) if index%2 else n//11
        facts=[(a,f"Hodnota pozice: {n} Kč."),(b,f"Nerealizovaný výsledek: {pnl} Kč."),(c,f"Vklady na účet: {n+773} Kč.")]
        summary=f"Hodnota pozice je {n} Kč, nerealizovaný výsledek {pnl} Kč."
        used,numbers=[a,b],[n,pnl]
        question="Jaká je hodnota pozice a nerealizovaný výsledek?"
        alternate="Shrň cenu celé investice a dosud nerealizovaný výsledek."
    elif family=="missing":
        facts=[(a,f"Cena kusu: {n} Kč."),(b,"Počet kusů a celková hodnota nejsou doloženy."),(c,f"Vklady celkem: {n+835} Kč.")]
        summary="Celkovou hodnotu nelze určit, počet kusů není doložen."
        used,numbers=[b],[]
        question="Jaká je celková hodnota pozice?"
        alternate="Lze určit hodnotu všech držených kusů dohromady?"
    else:
        raise ValueError("Invalid family")
    rng=random.Random(f"layout-v1:{split}:{family}:{index}")
    rng.shuffle(facts)
    if twin:
        facts.reverse()
    if split=="evaluation":
        question=alternate
    if layout==0:
        body="Podklady:\n"+"\n".join(f"[{k}] {v}" for k,v in facts)+"\nOtázka: "+question
    elif layout==1:
        body="Otázka: "+question+"\nPodklady:\n"+"\n".join(f"ID={k}; {v}" for k,v in facts)
    elif layout==2:
        body="Dotaz: "+question+"\nZáznamy:\n"+json.dumps([{"ref":k,"údaj":v} for k,v in facts],ensure_ascii=False)
    else:
        raise ValueError("Invalid layout")
    expected={"summary":summary,"evidenceIds":used}
    row={"messages":[{"role":"user","content":INSTRUCTION+"\n"+body},
                     {"role":"assistant","content":json.dumps(expected,ensure_ascii=False)}]}
    return row,{"family":family,"allowedIds":[a,b,c],"expectedNumbers":numbers,
                "pairId":f"{family}-{index}" if split=="evaluation" else None,"twin":twin}


def corpus(arm):
    if arm not in ARMS:
        raise ValueError("Invalid ablation arm")
    pairs={"train":[case("train",f,i,layout=(i%2 if arm=="mixed-layout" else 0))
                    for i in range(8) for f in FAMILIES],
           "validation":[case("validation",f,i,layout=0) for i in range(8,10) for f in FAMILIES],
           "evaluation":[case("evaluation",f,i,twin=t,layout=2) for i in range(10,12) for f in FAMILIES for t in (0,1)]}
    manifest={"schema":"financeos-layout-ablation-fixture-v1","syntheticOnly":True}
    rows,meta={},{}
    for split,values in pairs.items():
        rows[split],meta[split]=[v[0] for v in values],[v[1] for v in values]
        raw="".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows[split]).encode("utf-8")
        manifest[split]={"count":len(rows[split]),"sha256":sha(raw)}
        rows[split]=parse_rows(raw,manifest[split])
    return manifest,rows,meta


def paired_totals(observations):
    if len(observations)!=16:
        raise ValueError("Expected 16 counterfactual observations")
    result={mode:{k:0 for k in ("bothValid","bothEvidence","bothNumeric","bothExact")} for mode in ("base","adapter")}
    for a,b in zip(observations[::2],observations[1::2]):
        if not a["pairId"] or a["pairId"]!=b["pairId"] or (a["twin"],b["twin"])!=(0,1) or set(a["allowedIds"])&set(b["allowedIds"]):
            raise ValueError("Invalid counterfactual pair")
        for mode in result:
            for label,key in (("bothValid","validFormat"),("bothEvidence","exactEvidence"),("bothNumeric","numericMatch"),("bothExact","exactExpected")):
                result[mode][label]+=int(a[mode][key] and b[mode][key])
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--output",required=True)
    parser.add_argument("--arm",choices=ARMS,required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    result=run_experiment(args.model,args.output,"smollm2",corpus_fn=lambda:corpus(args.arm),schema=SCHEMA)
    result["arm"]=args.arm
    result["counterfactualPairs"]=8
    result["pairedTotals"]=paired_totals(result["observations"])
    result["limitations"]=["Single-checkpoint, single-seed matched layout ablation, not independent generalization.",
                           "Only training layout changes; validation and evaluation data are identical between arms.",
                           "Evaluation uses a third unseen layout with paired changed IDs and reversed evidence order.",
                           "Exact evidence/numbers/text are lexical checks, not semantic or production approval."]
    print(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
