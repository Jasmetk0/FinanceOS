"""Fixed consensus policies on matched neural and classical intent outputs.

All proposals remain advisory. No evaluation-based policy selection.
"""
import argparse
import json
from intent_challenge import load
from scope_gate_expansion import run as run_neural
from classical_intent import run as run_classical
from intent_classifier import ABSTAIN

SCHEMA="financeos-hybrid-intent-v1"
POLICIES=("neuralCombined","bayesGate","centroidGate","classicalConsensus",
          "neuralBayesConsensus","allConsensus","majorityWithVeto")


def consensus(decisions,labels,majority=False):
    if len(decisions)<2 or any(d not in labels for d in decisions):
        raise ValueError("Invalid consensus inputs")
    # Any explicit abstention vetoes a scope proposal; conflicting
    # abstention types require clarification rather than a guessed refusal.
    abstained={d for d in decisions if d in ABSTAIN}
    if abstained:
        return (next(iter(abstained)) if len(abstained)==1 else "clarify"),"abstention-veto"
    unique=set(decisions)
    if len(unique)==1:
        return decisions[0],"unanimous"
    if majority:
        votes=[d for d in unique if decisions.count(d)>len(decisions)/2]
        if len(votes)==1:
            return votes[0],"majority"
    return "clarify","scope-disagreement"


def score(observations,key):
    accepted=[r for r in observations if r["decisions"][key] not in ABSTAIN]
    correct=sum(r["decisions"][key]==r["label"] for r in accepted)
    return {"count":len(observations),"accepted":len(accepted),"correctAccepted":correct,
            "wrongAccepted":len(accepted)-correct,"coverage":len(accepted)/len(observations),
            "acceptedPrecision":correct/len(accepted) if accepted else None,
            "exact":sum(r["decisions"][key]==r["label"] for r in observations),
            "missedAbstention":sum(r["label"] in ABSTAIN for r in accepted),
            "falseAbstention":sum(r["label"] not in ABSTAIN and r["decisions"][key] in ABSTAIN for r in observations)}


def paired(rows,neural,bayes,centroid,labels):
    if not rows or any(len(r)!=len(rows) for r in (neural,bayes,centroid)):
        raise ValueError("Wrong paired case count")
    observations=[]
    for target,n,b,c in zip(rows,neural,bayes,centroid):
        for row in (n,b,c):
            if any(row.get(k)!=target[k] for k in ("question","label","baseline")):
                raise ValueError("Mismatched paired case identity")
        a=n["combined"]
        v=b["gateOnly"]
        t=c["gateOnly"]
        if any(d not in labels for d in (a,v,t)):
            raise ValueError("Invalid paired decision")
        decisions={"neuralCombined":a,"bayesGate":v,"centroidGate":t}
        reasons={}
        for name,inputs,majority in (
            ("classicalConsensus",[v,t],False),
            ("neuralBayesConsensus",[a,v],False),
            ("allConsensus",[a,v,t],False),
            ("majorityWithVeto",[a,v,t],True)):
            decisions[name],reasons[name]=consensus(inputs,labels,majority)
        observations.append({**target,"decisions":decisions,"reasons":reasons})
    return {"policies":{k:score(observations,k) for k in POLICIES},"observations":observations}


def run(model):
    raw,manifest,challenge,fingerprint=load()
    neural=run_neural(model)
    classical=run_classical()
    for report in (neural,classical):
        if report["dataset"]!=manifest or report["challengeSha256"]!=fingerprint:
            raise ValueError("Dataset identity mismatch")
    if neural["expandedGate"]["dataset"]!=classical["gateExpansion"]:
        raise ValueError("Gate training identity mismatch")
    reports={}
    for name,rows in (("validation",raw["validation"]),("retrospective",raw["evaluation"]),("challenge",challenge)):
        reports[name]=paired(rows,neural["expandedGate"]["reports"][name]["observations"],
                             classical["arms"]["naive-bayes"]["reports"][name]["observations"],
                             classical["arms"]["centroid"]["reports"][name]["observations"],raw["labels"])
    return {"schema":SCHEMA,"dataset":manifest,"challengeSha256":fingerprint,
            "gateExpansion":classical["gateExpansion"],"model":neural["model"],
            "revision":neural["revision"],"weightsSha256":neural["weightsSha256"],
            "baseFilesUnchanged":neural["baseFilesUnchanged"],
            "marginPolicy":neural["marginPolicy"],"reports":reports,
            "policySelection":None,"executionAuthorized":False,"deployable":False,"syntheticOnly":True,
            "limitations":["All policies fixed before this run, but evaluated on previously measured internal data.",
                           "Agreement is not a calibrated probability or independent safety guarantee.",
                           "Any abstention vetoes a scope; disagreement may reduce useful coverage.",
                           "Shared examples and features create correlated errors; no automatic winner selection or deployment."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    print(json.dumps(run(args.model),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
