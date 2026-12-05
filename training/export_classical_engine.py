"""Export the fixed classical models as data-only sparse weights for TypeScript.

No pickle, executable code, private questions or production authorization.
"""
import argparse
import json
import math
from pathlib import Path

from classical_intent import TextClassifier, METHODS
from intent_challenge import load
from scope_gate_expansion import load_extra
from intent_scope_gate import gate_label, GATE_LABELS, combine
from finetune import sha

SCHEMA="financeos-classical-engine-v1"


def packed(model):
    vocab=sorted(model.idf)
    indices={k:i for i,k in enumerate(vocab)}
    classes=[]
    for label in model.labels:
        value=model.models[label]
        if model.method=="centroid":
            weights=value
            bias=0.0
        else:
            weights={k:math.log(n+1) for k,n in value["counts"].items()}
            bias=-value["denominator"]
        classes.append({"label":label,"bias":bias,
                        "weights":sorted([[indices[k],v] for k,v in weights.items()])})
    return {"method":model.method,"vocabulary":vocab,
            "idf":[model.idf[k] for k in vocab] if model.method=="centroid" else [],
            "classes":classes}


def build():
    raw,manifest,challenge,fingerprint=load()
    extra,expansion=load_extra(raw,challenge)
    train=raw["trainExpanded"]
    gate_train=[{"question":r["question"],"label":gate_label(r["label"])} for r in train+extra]
    models={}
    probes=[]
    splits={"validation":raw["validation"],"retrospective":raw["evaluation"],"challenge":challenge}
    for name,rows in splits.items():
        probes.extend({"split":name,"question":r["question"],"label":r["label"]} for r in rows)
    # Additional portability probes, not accuracy or release evaluation.
    probes.extend({"split":"portability","question":q,"label":None} for q in (
        "ÚČET?", "ucet", "ЖЖЖ", "  DividendY!  ", "PŘÍJMY a výdaje", "AAPL / TSLA", "🦄",
        "Kolik jsem utratil?", "NEZNÁMÝ TICKER 123", "Výnosnost — přehled."
    ))
    for method in METHODS:
        router=TextClassifier(train,raw["labels"],method)
        gate=TextClassifier(gate_train,GATE_LABELS,method)
        models[method]={"router":packed(router),"gate":packed(gate)}
        for p in probes:
            r=router.predict(p["question"])
            g=gate.predict(p["question"])
            decision,reason=combine(r,g["decision"],0.0,False)
            p[method]={"router":r,"gate":g,"decision":decision,"reason":reason}
    bundle={"schema":SCHEMA,"training":{"routerCount":120,"gateCount":168,
            "routerSha256":manifest["trainExpanded"]["sha256"],"gateExtraSha256":expansion["sha256"]},
            "models":models,"executionAuthorized":False,"deployable":False,"syntheticOnly":True}
    return bundle,{"schema":"financeos-classical-engine-parity-v1","challengeSha256":fingerprint,"probes":probes}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",required=True)
    parser.add_argument("--pilot-confirmed",required=True,action="store_true")
    args=parser.parse_args()
    out=Path(args.output).resolve()
    if out.exists() or not out.parent.is_dir():
        raise ValueError("Expected new output directory")
    bundle,parity=build()
    out.mkdir(exist_ok=False)
    for name,obj in (("engine.json",bundle),("parity.json",parity)):
        data=json.dumps(obj,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode("utf-8")
        with (out/name).open("xb") as f:
            f.write(data)
        print(json.dumps({"file":name,"bytes":len(data),"sha256":sha(data)}))

if __name__=="__main__":
    main()
