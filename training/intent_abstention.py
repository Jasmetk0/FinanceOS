"""Validation-only margin rejection for the fixed frozen-encoder classifiers.

No probability calibration, production execution or challenge tuning.
"""
import argparse
import json
import math
from intent_challenge import run as run_challenge
from intent_classifier import ABSTAIN

SCHEMA="financeos-intent-abstention-v1"
# Predetermined grid: never expand or optimize it against evaluation rows.
THRESHOLDS=(0.0,0.25,0.5,0.75,1.0,1.5,2.0,3.0,4.0,6.0,8.0,None)
MIN_ACCEPTED=5
MIN_PRECISION=0.8


def checked(rows,predicted,labels):
    if not rows or len(rows)!=len(predicted) or len(labels)!=15 or len(set(labels))!=15 or not ABSTAIN<=set(labels):
        raise ValueError("Invalid policy inputs")
    for row,p in zip(rows,predicted):
        if row["label"] not in labels or p["decision"] not in labels or p["runnerUp"] not in labels or p["decision"]==p["runnerUp"]:
            raise ValueError("Invalid prediction labels")
        margin=p["margin"]
        if isinstance(margin,bool) or not isinstance(margin,(int,float)) or not math.isfinite(margin) or margin<0:
            raise ValueError("Invalid margin")


def apply_threshold(prediction,threshold):
    decision=prediction["decision"]
    if decision in ABSTAIN:
        return decision,"model-abstention"
    if threshold is None or prediction["margin"]<=threshold:
        return "clarify","margin-rejection"
    return decision,"scope-proposal"


def evaluate(rows,predicted,labels,threshold):
    checked(rows,predicted,labels)
    if threshold not in THRESHOLDS or isinstance(threshold,bool):
        raise ValueError("Unsupported threshold")
    observations=[]
    for row,p in zip(rows,predicted):
        decision,reason=apply_threshold(p,threshold)
        observations.append({"label":row["label"],"rawDecision":p["decision"],"margin":p["margin"],
                             "decision":decision,"reason":reason})
    accepted=[r for r in observations if r["reason"]=="scope-proposal"]
    correct=sum(r["label"]==r["decision"] for r in accepted)
    abstention_targets=sum(r["label"] in ABSTAIN for r in observations)
    result={"count":len(rows),"accepted":len(accepted),"correctAccepted":correct,
            "wrongAccepted":len(accepted)-correct,"coverage":len(accepted)/len(rows),
            "acceptedPrecision":correct/len(accepted) if accepted else None,
            "exactDecision":sum(r["label"]==r["decision"] for r in observations),
            "missedAbstention":sum(r["label"] in ABSTAIN for r in accepted),
            "abstentionTargets":abstention_targets,
            "falseAbstention":sum(r["label"] not in ABSTAIN and r["decision"] in ABSTAIN for r in observations),
            "marginRejected":sum(r["reason"]=="margin-rejection" for r in observations),
            "modelAbstained":sum(r["reason"]=="model-abstention" for r in observations)}
    return result,observations


def choose_validation_policy(rows,predicted,labels):
    checked(rows,predicted,labels)
    if len(rows)!=15 or {r["label"] for r in rows}!=set(labels):
        raise ValueError("Expected fixed balanced validation split")
    grid=[]
    for threshold in THRESHOLDS:
        metrics,_=evaluate(rows,predicted,labels,threshold)
        qualified=(metrics["accepted"]>=MIN_ACCEPTED and metrics["missedAbstention"]==0 and
                   metrics["acceptedPrecision"] is not None and metrics["acceptedPrecision"]>=MIN_PRECISION)
        grid.append({"threshold":threshold,"qualified":qualified,**metrics})
    eligible=[r for r in grid if r["qualified"]]
    # Maximum useful coverage among qualifying policies; then precision,
    # then larger threshold. No eligible policy -> reject every scope.
    selected=max(eligible,key=lambda r:(r["accepted"],r["acceptedPrecision"],r["threshold"])) if eligible else grid[-1]
    return {"schema":"financeos-intent-margin-policy-v1","threshold":selected["threshold"],
            "qualified":bool(eligible),"source":"validation-only","minimumAccepted":MIN_ACCEPTED,
            "minimumAcceptedPrecision":MIN_PRECISION,"requiresZeroMissedAbstentions":True,
            "validation":selected,"grid":grid,"executionAuthorized":False}


def run(model):
    result=run_challenge(model,validation_policy=choose_validation_policy)
    labels=result["labels"]
    policies=result["validationPolicies"]
    for name,policy in policies.items():
        for key,arm in (("retrospective",result["arms"][name]),
                        ("challenge",result["additionalEvaluation"]["arms"][name])):
            rows=arm["observations"]
            metrics,observations=evaluate(rows,rows,labels,policy["threshold"])
            policy[key]={"metrics":metrics,"observations":observations}
    result["schema"]=SCHEMA
    result["policySelection"]="validation-only fixed grid; no eligible policy rejects every scope"
    result["limitations"]=[
        "15 validation questions, one per class; thresholds selected on this tiny split are unstable.",
        "Same training and challenge fixtures as earlier development experiments; not independent release holdout.",
        "Margin is a logit difference, not calibrated confidence or a probability of correctness.",
        "Reject-all is an explicit allowed outcome, not a successful classifier.",
        "All scope proposals require explicit user confirmation; no execution or deployment."
    ]
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    print(json.dumps(run(args.model),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
