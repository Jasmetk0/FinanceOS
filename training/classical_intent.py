"""Dependency-free text classifiers on the exact existing intent fixtures."""
import argparse
from collections import Counter
import json
import math
import statistics
import time

from intent_challenge import load, normalize
from scope_gate_expansion import load_extra
from intent_scope_gate import gate_label, GATE_LABELS, evaluate
from intent_classifier import metrics

SCHEMA="financeos-classical-intent-v1"
METHODS=("centroid","naive-bayes")


def features(question):
    words=normalize(question).split()
    if not words:
        return Counter()
    result=Counter("w:"+w for w in words)
    result.update("b:"+a+" "+b for a,b in zip(words,words[1:]))
    for w in words:
        padded="^"+w+"$"
        for n in (3,4):
            result.update("c:"+padded[i:i+n] for i in range(len(padded)-n+1))
    return result


def normalized_vector(values):
    norm=math.sqrt(sum(v*v for v in values.values()))
    return {k:v/norm for k,v in values.items()} if norm else {}


class TextClassifier:
    def __init__(self, rows, labels, method):
        if method not in METHODS or not rows or len(set(labels))!=len(labels) or len(labels)<2:
            raise ValueError("Invalid classifier")
        self.labels=tuple(labels)
        self.method=method
        documents=[(r["label"],features(r["question"])) for r in rows]
        if any(label not in labels or not f for label,f in documents) or set(label for label,_ in documents)!=set(labels):
            raise ValueError("Invalid training classes")
        df=Counter()
        for _,f in documents:
            df.update(f.keys())
        self.idf={k:math.log((1+len(rows))/(1+n))+1 for k,n in df.items()}
        totals={label:Counter() for label in labels}
        for label,f in documents:
            totals[label].update(self.vector(f) if method=="centroid" else f)
        if method=="centroid":
            self.models={label:normalized_vector(v) for label,v in totals.items()}
        else:
            size=len(self.idf)
            self.models={label:{"counts":dict(v),"denominator":math.log(sum(v.values())+size)} for label,v in totals.items()}

    def vector(self,f):
        return normalized_vector({k:(1+math.log(n))*self.idf[k] for k,n in f.items() if k in self.idf})

    def predict(self,question):
        f=features(question)
        known={k:n for k,n in f.items() if k in self.idf}
        if self.method=="centroid":
            v=self.vector(known)
            scores={label:sum(x*self.models[label].get(k,0) for k,x in v.items()) for label in self.labels}
        else:
            # Equal class priors and Laplace smoothing; compare mean feature
            # log likelihood, not calibrated posterior probabilities.
            count=sum(known.values())
            scores={label:(sum(n*(math.log(self.models[label]["counts"].get(k,0)+1)-self.models[label]["denominator"])
                                for k,n in known.items())/count if count else 0.0) for label in self.labels}
        ranked=sorted(scores,key=lambda k:(-scores[k],k))
        margin=scores[ranked[0]]-scores[ranked[1]]
        tied=margin<=1e-12
        if not known or tied:
            # A tie/no known features never grants a supported scope.
            decision="clarify" if "clarify" in self.labels else ranked[0]
            runner=next(k for k in ranked if k!=decision)
        else:
            decision,runner=ranked[:2]
        return {"decision":decision,"runnerUp":runner,"margin":margin,"knownFeatures":len(known),"tieOrUnknown":not known or tied}


def timed_predictions(model,rows):
    result=[]
    times=[]
    for row in rows:
        start=time.perf_counter_ns()
        result.append(model.predict(row["question"]))
        times.append((time.perf_counter_ns()-start)/1000)
    return result,{"medianMicroseconds":statistics.median(times),"maxMicroseconds":max(times),"count":len(times)}


def run():
    raw,manifest,challenge,fingerprint=load()
    extra,expansion=load_extra(raw,challenge)
    labels=raw["labels"]
    train=raw["trainExpanded"]
    gate_train=[{"question":r["question"],"label":gate_label(r["label"])} for r in train+extra]
    splits={"validation":raw["validation"],"retrospective":raw["evaluation"],"challenge":challenge}
    arms={}
    for method in METHODS:
        start=time.perf_counter_ns()
        router=TextClassifier(train,labels,method)
        gate=TextClassifier(gate_train,GATE_LABELS,method)
        fit_ms=(time.perf_counter_ns()-start)/1e6
        reports={}
        for name,rows in splits.items():
            routes,rt=timed_predictions(router,rows)
            gates,gt=timed_predictions(gate,rows)
            # Use only the raw and veto-only comparisons. The margin policies
            # from neural logits are not transferable to these score scales.
            report=evaluate(rows,routes,gates,0.0,labels)
            report["policies"]={k:report["policies"][k] for k in ("raw","gateOnly")}
            for obs in report["observations"]:
                for key in ("margin","marginReason","combined","combinedReason"):
                    obs.pop(key)
            reports[name]={**report,"routerLatency":rt,"gateLatency":gt}
        arms[method]={"fitMilliseconds":fit_ms,"routerVocabulary":len(router.idf),
                      "gateVocabulary":len(gate.idf),"reports":reports}
    return {"schema":SCHEMA,"dataset":manifest,"challengeSha256":fingerprint,"gateExpansion":expansion,
            "configuration":{"features":"normalized word unigrams/bigrams and within-word character trigrams/4-grams",
                             "centroid":"sublinear TF-IDF and cosine centroid","naiveBayes":"multinomial Laplace smoothing, uniform prior",
                             "tiePolicy":"clarify","externalDependencies":False},
            "baseline":{k:metrics(rows,[r["baseline"] for r in rows],labels) for k,rows in splits.items()},
            "arms":arms,"executionAuthorized":False,"deployable":False,"syntheticOnly":True,
            "limitations":["Same retrospective fixtures as neural experiments, not independent holdout.",
                           "Timings are local single-query warm Python inference including feature extraction; not a matched Qwen speed benchmark.",
                           "No margin calibration or automatic selection of a winning model; no production integration."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    parser.parse_args()
    print(json.dumps(run(),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
