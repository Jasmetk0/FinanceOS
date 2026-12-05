"""Evaluation-only challenge of the fixed expanded multi-metric models."""
import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess
from finetune import sha
from intent_challenge import normalize
from multimetric import fixture, MultiMetric, METHODS, score
from multimetric_diversity import load_extra
from multimetric_policy import observe, signed_scores, fit_policy, select, POLICIES

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-multimetric-challenge-v1"
KINDS={"paraphrase":8,"combination":4,"negation":4,"unsupported":4,"ambiguous":4}


def validate_challenge(raw,original,extra):
    if not isinstance(raw,dict) or set(raw)!={"schema","trainingEligible","independentReview","rows"} or raw["schema"]!="financeos-multimetric-challenge-fixture-v1" or raw["trainingEligible"] is not False or raw["independentReview"] is not False:
        raise ValueError("Invalid challenge contract")
    rows=raw["rows"]
    if not isinstance(rows,list) or len(rows)!=96:
        raise ValueError("Wrong challenge count")
    seen={scope:{normalize(r["question"]) for r in data["train"]+data["validation"]+data["evaluation"]+extra[scope]} for scope,data in original["scopes"].items()}
    counts=Counter()
    for r in rows:
        if not isinstance(r,dict) or set(r)!={"scope","kind","question","expected","baseline"} or r["scope"] not in seen or r["kind"] not in KINDS or not isinstance(r["question"],str) or not 1<=len(r["question"])<=300:
            raise ValueError("Invalid challenge row")
        labels=original["scopes"][r["scope"]]["labels"]
        for key in ("expected","baseline"):
            ids=r[key]
            if not isinstance(ids,list) or any(v not in labels for v in ids) or len(set(ids))!=len(ids):
                raise ValueError("Invalid metric IDs")
        expected=r["expected"]
        if (r["kind"] in ("unsupported","ambiguous") and expected) or (r["kind"] in ("paraphrase","negation") and len(expected)!=1) or (r["kind"]=="combination" and len(expected)<2):
            raise ValueError("Wrong target cardinality")
        key=normalize(r["question"])
        if not key or key in seen[r["scope"]]:
            raise ValueError("Duplicate or leaked challenge")
        seen[r["scope"]].add(key)
        counts[r["scope"],r["kind"]]+=1
    if counts!={(s,k):n for s in seen for k,n in KINDS.items()}:
        raise ValueError("Wrong challenge composition")
    return rows


def load_challenge(original,extra):
    p=subprocess.run(["node",str(ROOT/"scripts/build-ai-multimetric-challenge.mjs")],cwd=ROOT,
                     stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not p.stdout or len(p.stdout)>1024*1024:
        raise ValueError("Invalid challenge bytes")
    return validate_challenge(json.loads(p.stdout),original,extra),sha(p.stdout)


def error_kind(expected,predicted):
    a,b=set(expected),set(predicted)
    if a==b:return "exact"
    if not a:return "missed-abstention"
    if not b:return "false-abstention"
    if not a&b:return "wrong-metrics"
    if a-b and b-a:return "mixed-extra-missing"
    if a-b:return "missing-metrics"
    return "extra-metrics"


def analyze(rows,decisions):
    if not rows or len(rows)!=len(decisions):
        raise ValueError("Invalid observations")
    observations=[{**r,"selected":d,"error":error_kind(r["expected"],d),
                   "extra":sorted(set(d)-set(r["expected"])),"missing":sorted(set(r["expected"])-set(d))}
                  for r,d in zip(rows,decisions)]
    def stats(subset):
        return {**score(subset,[r["selected"] for r in subset]),
                "errors":dict(Counter(r["error"] for r in subset))}
    return {"total":stats(observations),
            "byKind":{k:stats([r for r in observations if r["kind"]==k]) for k in KINDS},
            "byScope":{s:stats([r for r in observations if r["scope"]==s]) for s in sorted({r["scope"] for r in observations})},
            "observations":observations}


def run():
    original,original_digest=fixture()
    extra,extra_digest=load_extra(original)
    models={}
    validation=[]
    for scope,data in original["scopes"].items():
        models[scope]={m:MultiMetric(data["train"]+extra[scope],data["labels"],m) for m in METHODS}
        validation.extend({**r,"scope":scope,"labels":data["labels"]} for r in observe(data,models[scope],"validation"))
    policies={p:fit_policy(validation,p) for p in POLICIES}
    # Load and score challenge only after every policy is frozen.
    rows,digest=load_challenge(original,extra)
    observed=[{**r,"labels":original["scopes"][r["scope"]]["labels"],
               "scores":{m:signed_scores(model,r["question"]) for m,model in models[r["scope"]].items()}}
              for r in rows]
    predictions={"rules":[r["baseline"] for r in rows]}
    for m in METHODS:
        predictions[m]=[[l for l in r["labels"] if r["scores"][m][l]>0] for r in observed]
    predictions["intersection"]=[[l for l in r["labels"] if l in a and l in b] for r,a,b in zip(observed,predictions[METHODS[0]],predictions[METHODS[1]])]
    for name,p in policies.items():
        predictions["selective-"+name]=[select(r,r["labels"],name,p["thresholds"]) for r in observed]
    return {"schema":SCHEMA,"originalSha256":original_digest,"expansionSha256":extra_digest,"challengeSha256":digest,
            "trainingCount":204,"validationCount":42,"challengeCount":96,
            "trainingEligible":False,"independentReview":False,"syntheticOnly":True,
            "policies":{n:{k:p[k] for k in ("qualified","thresholds","validation","source")} for n,p in policies.items()},
            "reports":{name:analyze(rows,d) for name,d in predictions.items()},
            "executionAuthorized":False,"deployable":False,
            "limitations":["Fresh internally authored challenge, not independently reviewed or blind holdout.",
                           "Error categories describe set differences, not causal explanations.",
                           "Negation and unsupported cases require semantic understanding; correct IDs alone do not prove it.",
                           "No challenge-based tuning, promotion, financial evidence access or production integration."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    print(json.dumps(run(),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
