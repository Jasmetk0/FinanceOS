"""Validation-only selective multi-metric policies on fixed development data."""
import argparse
import json
import math
from multimetric import fixture, MultiMetric, score, METHODS

SCHEMA="financeos-multimetric-policy-v1"
GRIDS={"centroid":(0,0.01,0.025,0.05,0.075,0.1,0.15,0.2,0.3),
       "naive-bayes":(0,0.005,0.01,0.025,0.05,0.075,0.1,0.2,0.3)}
POLICIES=("centroid","naive-bayes","agreement","rule-agreement")
MIN_ACCEPTED=8
MIN_PRECISION=0.8


def signed_scores(model,question):
    result={}
    for label in model.labels:
        p=model.models[label].predict(question)
        if p["tieOrUnknown"]:
            result[label]=0.0
        else:
            result[label]=p["margin"] if p["decision"]=="selected" else -p["margin"]
    return result


def observe(data,models,split):
    return [{**r,"scores":{m:signed_scores(model,r["question"]) for m,model in models.items()}}
            for r in data[split]]


def select(row,labels,policy,thresholds):
    if policy not in POLICIES:
        raise ValueError("Invalid policy")
    if thresholds is None:
        return []
    methods=(policy,) if policy in METHODS else METHODS
    if set(thresholds)!=set(methods) or any(t not in GRIDS[m] or isinstance(t,bool) for m,t in thresholds.items()):
        raise ValueError("Invalid threshold")
    for m in methods:
        scores=row["scores"][m]
        if set(scores)!=set(labels) or any(isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) for v in scores.values()):
            raise ValueError("Invalid score")
    selected=[l for l in labels if all(row["scores"][m][l]>thresholds[m] for m in methods)]
    if policy=="rule-agreement":
        # Require the entire nonempty rule set to match the learned set.
        # Never silently remove some of the requested fields by intersection.
        return selected if set(selected)==set(row["baseline"]) else []
    return selected


def candidates(policy):
    if policy in METHODS:
        return [{policy:t} for t in GRIDS[policy]]
    return [{METHODS[0]:a,METHODS[1]:b} for a in GRIDS[METHODS[0]] for b in GRIDS[METHODS[1]]]


def evaluate(rows,policy,thresholds):
    predictions=[select(r,r["labels"],policy,thresholds) for r in rows]
    return score(rows,predictions),predictions


def fit_policy(rows,policy):
    if len(rows)!=42 or sum(not r["expected"] for r in rows)!=8:
        raise ValueError("Expected fixed validation inventory")
    trials=[]
    for threshold in candidates(policy):
        metrics,_=evaluate(rows,policy,threshold)
        eligible=(metrics["accepted"]>=MIN_ACCEPTED and metrics["missedEmpty"]==0 and
                  metrics["acceptedPrecision"] is not None and metrics["acceptedPrecision"]>=MIN_PRECISION)
        trials.append({"thresholds":threshold,"qualified":eligible,"metrics":metrics})
    eligible=[t for t in trials if t["qualified"]]
    # Fixed ordering for ties; no evaluation-informed choices.
    winner=max(eligible,key=lambda t:(t["metrics"]["accepted"],t["metrics"]["exactAccepted"],sum(t["thresholds"].values()))) if eligible else None
    thresholds=winner["thresholds"] if winner else None
    metrics,_=evaluate(rows,policy,thresholds)
    return {"thresholds":thresholds,"qualified":winner is not None,"validation":metrics,"trials":trials,
            "source":"validation-only","executionAuthorized":False}


def run():
    raw,digest=fixture()
    validation=[]
    models={}
    for scope,data in raw["scopes"].items():
        models[scope]={m:MultiMetric(data["train"],data["labels"],m) for m in METHODS}
        validation.extend({**r,"scope":scope,"labels":data["labels"]} for r in observe(data,models[scope],"validation"))
    policies={p:fit_policy(validation,p) for p in POLICIES}
    # Test predictions are produced only after all policies are frozen.
    evaluation=[]
    for scope,data in raw["scopes"].items():
        evaluation.extend({**r,"scope":scope,"labels":data["labels"]} for r in observe(data,models[scope],"evaluation"))
    for name,p in policies.items():
        metrics,predictions=evaluate(evaluation,name,p["thresholds"])
        p["evaluation"]=metrics
        p["evaluationObservations"]=[{"scope":r["scope"],"question":r["question"],"expected":r["expected"],"selected":d}
                                    for r,d in zip(evaluation,predictions)]
    return {"schema":SCHEMA,"fixtureSha256":digest,"trainingCount":128,"validationCount":42,"evaluationCount":76,
            "configuration":{"minimumAccepted":MIN_ACCEPTED,"minimumExactAcceptedPrecision":MIN_PRECISION,
                             "requiresZeroMissedEmpty":True,"grids":GRIDS,"fallback":"reject all"},
            "rules":{"validation":score(validation,[r["baseline"] for r in validation]),
                     "evaluation":score(evaluation,[r["baseline"] for r in evaluation])},
            "policies":policies,"syntheticOnly":True,"executionAuthorized":False,"deployable":False,
            "limitations":["Previously measured internal corpus; not independent holdout.",
                           "Thresholds use small validation set with phrase-style shift to evaluation.",
                           "Margins are method-specific scores, not calibrated confidence.",
                           "Empty output is a request for clarification, not a successful financial answer.",
                           "No production integration or automatic winner selection."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    parser.parse_args()
    print(json.dumps(run(),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
