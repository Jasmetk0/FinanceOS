"""Matched training-only expansion of the classical metric selectors."""
import argparse
import json
from pathlib import Path
import subprocess
import time

from finetune import sha
from intent_challenge import normalize
from multimetric import fixture,MultiMetric,METHODS,score
from multimetric_policy import observe,fit_policy,evaluate,POLICIES

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-multimetric-diversity-v1"


def validate_extra(raw,original):
    if not isinstance(raw,dict) or set(raw)!={"schema","added"} or raw["schema"]!="financeos-multimetric-diversity-fixture-v1" or set(raw["added"])!=set(original["scopes"]):
        raise ValueError("Invalid expansion")
    for scope,data in original["scopes"].items():
        rows=raw["added"][scope]
        labels=data["labels"]
        if not isinstance(rows,list) or len(rows)!=2*len(labels)+8:
            raise ValueError("Wrong expansion size")
        seen={normalize(r["question"]) for split in ("train","validation","evaluation") for r in data[split]}
        for r in rows:
            if not isinstance(r,dict) or set(r)!={"question","expected"} or not isinstance(r["question"],str) or not 1<=len(r["question"])<=300 or not isinstance(r["expected"],list) or any(v not in labels for v in r["expected"]) or len(set(r["expected"]))!=len(r["expected"]):
                raise ValueError("Invalid expansion row")
            key=normalize(r["question"])
            if not key or key in seen:
                raise ValueError("Duplicate or leaked question")
            seen.add(key)
        if any(sum(r["expected"]==[l] for r in rows)!=2 for l in labels) or sum(len(r["expected"])>1 for r in rows)!=4 or sum(not r["expected"] for r in rows)!=4:
            raise ValueError("Wrong expansion composition")
    return raw["added"]


def load_extra(original):
    p=subprocess.run(["node",str(ROOT/"scripts/build-ai-multimetric-diversity.mjs")],cwd=ROOT,
                     stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not p.stdout or len(p.stdout)>1024*1024:
        raise ValueError("Invalid expansion bytes")
    return validate_extra(json.loads(p.stdout),original),sha(p.stdout)


def run():
    raw,digest=fixture()
    extra,extra_digest=load_extra(raw)
    arms={}
    start=time.perf_counter_ns()
    # Train both arms and freeze every policy before any evaluation prediction.
    fitted={}
    for name in ("original","expanded"):
        validation=[]
        models={}
        for scope,data in raw["scopes"].items():
            train=data["train"]+(extra[scope] if name=="expanded" else [])
            models[scope]={m:MultiMetric(train,data["labels"],m) for m in METHODS}
            validation.extend({**r,"scope":scope,"labels":data["labels"]} for r in observe(data,models[scope],"validation"))
        policies={p:fit_policy(validation,p) for p in POLICIES}
        fitted[name]=(models,validation,policies)
    for name,(models,validation,policies) in fitted.items():
        evaluation=[]
        for scope,data in raw["scopes"].items():
            evaluation.extend({**r,"scope":scope,"labels":data["labels"]} for r in observe(data,models[scope],"evaluation"))
        def raw_report(rows):
            predictions={m:[[l for l in r["labels"] if r["scores"][m][l]>0] for r in rows] for m in METHODS}
            predictions["intersection"]=[[l for l in r["labels"] if l in a and l in b] for r,a,b in zip(rows,predictions[METHODS[0]],predictions[METHODS[1]])]
            return {m:score(rows,d) for m,d in predictions.items()}
        for p,policy in policies.items():
            metrics,predictions=evaluate(evaluation,p,policy["thresholds"])
            policy["evaluation"]=metrics
            policy["evaluationObservations"]=[{"scope":r["scope"],"question":r["question"],"expected":r["expected"],"selected":d} for r,d in zip(evaluation,predictions)]
        arms[name]={"trainingCount":128+(76 if name=="expanded" else 0),
                    "raw":{"validation":raw_report(validation),"evaluation":raw_report(evaluation)},
                    "policies":policies}
    return {"schema":SCHEMA,"fixtureSha256":digest,"extraSha256":extra_digest,
            "expansionCount":76,"validationCount":42,"evaluationCount":76,
            "arms":arms,"elapsedMilliseconds":(time.perf_counter_ns()-start)/1e6,
            "syntheticOnly":True,"executionAuthorized":False,"deployable":False,
            "limitations":["Expansion authored after observing earlier development outcomes; evaluation is retrospective, not independent holdout.",
                           "Two additional single-metric paraphrases per metric, four multi-metric and four empty cases per scope.",
                           "All thresholds chosen exclusively on unchanged validation before evaluation prediction.",
                           "No automatic promotion, financial values, evidence access or production integration."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    print(json.dumps(run(),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
