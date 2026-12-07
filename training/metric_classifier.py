"""Question-only, scope-conditioned metric classification.

Train on Czech phrases, never financial values. Outputs metric identifiers or
clarify. No production integration or automatic evidence access.
"""
import argparse
import json
from pathlib import Path
import subprocess
import time
from classical_intent import TextClassifier, METHODS, timed_predictions
from intent_challenge import normalize
from finetune import sha

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-metric-classifier-v1"
SCOPES={"budget":9,"portfolio":9,"position":4,"goal":4}
SPLITS={"train":4,"validation":1,"evaluation":2}


def validate(raw):
    if not isinstance(raw,dict) or set(raw)!={"schema","scopes"} or raw["schema"]!="financeos-metric-classifier-fixture-v1" or set(raw["scopes"])!=set(SCOPES):
        raise ValueError("Invalid metric fixture")
    for scope,count in SCOPES.items():
        data=raw["scopes"][scope]
        labels=data["labels"]
        if set(data)!={"labels",*SPLITS} or len(labels)!=count or len(set(labels))!=count or labels[-1]!="clarify" or any(not isinstance(l,str) or not l.startswith(scope+"-") for l in labels[:-1]):
            raise ValueError("Invalid scope catalog")
        seen=set()
        for split,n in SPLITS.items():
            rows=data[split]
            if len(rows)!=count*n:
                raise ValueError("Wrong split count")
            for r in rows:
                if set(r)!={"question","label","baseline"} or not isinstance(r["question"],str) or not 1<=len(r["question"])<=300 or r["label"] not in labels or not isinstance(r["baseline"],list) or any(b not in labels[:-1] for b in r["baseline"]) or len(set(r["baseline"]))!=len(r["baseline"]):
                    raise ValueError("Invalid metric row")
                key=normalize(r["question"])
                if not key or key in seen:
                    raise ValueError("Duplicate scoped question")
                seen.add(key)
            if any(sum(r["label"]==l for r in rows)!=n for l in labels):
                raise ValueError("Unbalanced classes")
    return raw


def fixture():
    result=subprocess.run(["node",str(ROOT/"scripts/build-ai-metric-classifier.mjs")],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not result.stdout or len(result.stdout)>1024*1024:
        raise ValueError("Invalid fixture bytes")
    raw=validate(json.loads(result.stdout))
    return raw,sha(result.stdout)


def summarize(rows,decisions,labels):
    if not rows or len(rows)!=len(decisions) or any(d not in labels for d in decisions):
        raise ValueError("Invalid metric decisions")
    accepted=[(r,d) for r,d in zip(rows,decisions) if d!="clarify"]
    correct=sum(r["label"]==d for r,d in accepted)
    return {"count":len(rows),"exact":sum(r["label"]==d for r,d in zip(rows,decisions)),
            "accepted":len(accepted),"correctAccepted":correct,"wrongAccepted":len(accepted)-correct,
            "acceptedPrecision":correct/len(accepted) if accepted else None,
            "missedClarification":sum(r["label"]=="clarify" for r,d in accepted),
            "falseClarification":sum(r["label"]!="clarify" and d=="clarify" for r,d in zip(rows,decisions))}


def baseline(row):
    return row["baseline"][0] if len(row["baseline"])==1 else "clarify"


def run():
    raw,digest=fixture()
    scopes={}
    totals={split:{method:[] for method in ("rules",*METHODS)} for split in ("validation","evaluation")}
    all_rows={split:[] for split in totals}
    start=time.perf_counter_ns()
    for scope,data in raw["scopes"].items():
        labels=data["labels"]
        # Drop baseline annotations before fitting, to isolate text and label.
        train=[{"question":r["question"],"label":r["label"]} for r in data["train"]]
        models={method:TextClassifier(train,labels,method) for method in METHODS}
        reports={}
        for split in totals:
            rows=data[split]
            decisions={"rules":[baseline(r) for r in rows]}
            predictions={}
            latency={}
            for method,model in models.items():
                p,latency[method]=timed_predictions(model,rows)
                predictions[method]=p
                decisions[method]=[v["decision"] for v in p]
            reports[split]={"metrics":{m:summarize(rows,d,labels) for m,d in decisions.items()},
                            "observations":[{**r,"rules":decisions["rules"][i],**{m:p[i] for m,p in predictions.items()}} for i,r in enumerate(rows)],
                            "latency":latency}
            all_rows[split].extend(rows)
            for m,d in decisions.items():
                totals[split][m].extend(d)
        scopes[scope]={"labels":labels,"trainCount":len(train),"reports":reports}
    labels=list({l for d in raw["scopes"].values() for l in d["labels"]})
    return {"schema":SCHEMA,"fixtureSha256":digest,"trainingCount":104,"validationCount":26,"evaluationCount":52,
            "scopes":scopes,"totals":{s:{m:summarize(all_rows[s],d,labels) for m,d in arms.items()} for s,arms in totals.items()},
            "elapsedMilliseconds":(time.perf_counter_ns()-start)/1e6,
            "syntheticOnly":True,"modelInput":"question text within manually selected scope","valuesInModelInput":False,
            "executionAuthorized":False,"deployable":False,"limitations":[
              "Single metric classification only; multi-metric requests map to clarify, not a general answer.",
              "Rule baseline adapted to single-label protocol; multi-highlight capability is not evaluated here.",
              "Small internally authored dataset, not independently reviewed or blind holdout.",
              "No threshold tuning, automatic model selection, financial values or production integration."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    parser.parse_args()
    print(json.dumps(run(),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
