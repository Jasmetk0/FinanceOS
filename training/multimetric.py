"""Offline scoped multi-label classification with independent binary models.

Each classifier predicts only whether one canonical metric is requested.
Empty selections are valid abstentions; values and evidence never enter fitting.
"""
import argparse
import json
from pathlib import Path
import subprocess
import time

from classical_intent import TextClassifier, METHODS
from intent_challenge import normalize
from finetune import sha

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-multimetric-v1"
SCOPES={"budget":8,"portfolio":8,"position":3,"goal":3}
SPLITS={"train":(4,10,7),"validation":(1,5,3),"evaluation":(2,8,5)}
POLICIES=("rules",*METHODS,"intersection")


def validate(raw):
    if not isinstance(raw,dict) or set(raw)!={"schema","scopes"} or raw["schema"]!="financeos-multimetric-fixture-v1" or set(raw["scopes"])!=set(SCOPES):
        raise ValueError("Invalid fixture")
    for scope,count in SCOPES.items():
        data=raw["scopes"][scope]
        labels=data["labels"]
        if set(data)!={"labels",*SPLITS} or len(labels)!=count or len(set(labels))!=count or any(not isinstance(l,str) or not l.startswith(scope+"-") for l in labels):
            raise ValueError("Invalid labels")
        seen=set()
        for split,(single,extra,multiple) in SPLITS.items():
            rows=data[split]
            if len(rows)!=count*single+extra:
                raise ValueError("Wrong split count")
            for r in rows:
                if set(r)!={"question","expected","baseline"} or not isinstance(r["question"],str) or not 1<=len(r["question"])<=300:
                    raise ValueError("Invalid question")
                for key in ("expected","baseline"):
                    ids=r[key]
                    if not isinstance(ids,list) or any(v not in labels for v in ids) or len(set(ids))!=len(ids):
                        raise ValueError("Invalid metric selection")
                key=normalize(r["question"])
                if not key or key in seen:
                    raise ValueError("Duplicate scoped question")
                seen.add(key)
            if any(sum(r["expected"]==[l] for r in rows)!=single for l in labels) or sum(len(r["expected"])>1 for r in rows)!=multiple or sum(not r["expected"] for r in rows)!=extra-multiple:
                raise ValueError("Wrong class composition")
    return raw


def fixture():
    result=subprocess.run(["node",str(ROOT/"scripts/build-ai-multimetric.mjs")],cwd=ROOT,
                          stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not result.stdout or len(result.stdout)>1024*1024:
        raise ValueError("Invalid fixture bytes")
    return validate(json.loads(result.stdout)),sha(result.stdout)


class MultiMetric:
    def __init__(self,rows,labels,method):
        self.labels=tuple(labels)
        self.models={label:TextClassifier(
            [{"question":r["question"],"label":"selected" if label in r["expected"] else "clarify"} for r in rows],
            ["selected","clarify"],method) for label in self.labels}

    def predict(self,question):
        # Each binary classifier uses equal priors in Bayes mode.
        # Ties or unknown features produce the negative class.
        return [label for label in self.labels if self.models[label].predict(question)["decision"]=="selected"]


def score(rows,decisions):
    if not rows or len(rows)!=len(decisions):
        raise ValueError("Wrong paired case count")
    pairs=[(set(r["expected"]),set(d)) for r,d in zip(rows,decisions)]
    tp=sum(len(a&b) for a,b in pairs)
    fp=sum(len(b-a) for a,b in pairs)
    fn=sum(len(a-b) for a,b in pairs)
    accepted=sum(bool(b) for a,b in pairs)
    exact=sum(a==b for a,b in pairs)
    exact_accepted=sum(bool(b) and a==b for a,b in pairs)
    multi=[(a,b) for a,b in pairs if len(a)>1]
    empty=[(a,b) for a,b in pairs if not a]
    return {"count":len(rows),"exactSet":exact,"accepted":accepted,"exactAccepted":exact_accepted,
            "wrongAccepted":accepted-exact_accepted,"acceptedPrecision":exact_accepted/accepted if accepted else None,
            "microPrecision":tp/(tp+fp) if tp+fp else None,"microRecall":tp/(tp+fn) if tp+fn else None,
            "microF1":2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else None,
            "truePositiveIds":tp,"extraIds":fp,"missingIds":fn,
            "multiCount":len(multi),"multiExact":sum(a==b for a,b in multi),
            "emptyCount":len(empty),"missedEmpty":sum(bool(b) for a,b in empty),
            "falseEmpty":sum(bool(a) and not b for a,b in pairs)}


def run():
    raw,digest=fixture()
    scopes={}
    total_rows={split:[] for split in ("validation","evaluation")}
    total_decisions={split:{p:[] for p in POLICIES} for split in total_rows}
    started=time.perf_counter_ns()
    for scope,data in raw["scopes"].items():
        labels=data["labels"]
        models={method:MultiMetric(data["train"],labels,method) for method in METHODS}
        reports={}
        for split in total_rows:
            rows=data[split]
            decisions={"rules":[r["baseline"] for r in rows]}
            for method,model in models.items():
                decisions[method]=[model.predict(r["question"]) for r in rows]
            decisions["intersection"]=[[l for l in labels if l in a and l in b]
                                       for a,b in zip(decisions["centroid"],decisions["naive-bayes"])]
            for p,predictions in decisions.items():
                if any(len(set(ids))!=len(ids) or not set(ids)<=set(labels) for ids in predictions):
                    raise ValueError("Out-of-scope metric")
                total_decisions[split][p].extend(predictions)
            total_rows[split].extend(rows)
            reports[split]={"metrics":{p:score(rows,d) for p,d in decisions.items()},
                            "observations":[{**r,"predictions":{p:d[i] for p,d in decisions.items()}} for i,r in enumerate(rows)]}
        scopes[scope]={"labels":labels,"trainCount":len(data["train"]),"reports":reports}
    return {"schema":SCHEMA,"fixtureSha256":digest,"trainingCount":128,"validationCount":42,"evaluationCount":76,
            "configuration":{"methods":METHODS,"binaryHeadsPerMethod":22,"threshold":"default class argmax, no tuning","intersection":"include only IDs selected by both methods"},
            "scopes":scopes,"totals":{s:{p:score(total_rows[s],d) for p,d in arms.items()} for s,arms in total_decisions.items()},
            "elapsedMilliseconds":(time.perf_counter_ns()-started)/1e6,
            "syntheticOnly":True,"valuesInModelInput":False,"executionAuthorized":False,"deployable":False,
            "limitations":["Single-metric rows retain previous splits; new combinations and empty examples authored internally after earlier experiments.",
                           "No independent review or release holdout, no semantic equivalence guarantee.",
                           "Intersection may omit required metrics; exact set rather than partial correctness is primary.",
                           "No automatic model selection, financial evidence access or chat integration."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    parser.parse_args()
    print(json.dumps(run(),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
