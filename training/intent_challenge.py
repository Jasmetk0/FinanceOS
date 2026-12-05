"""Fresh, internally authored challenge evaluation for frozen intent heads."""
import argparse
import json
from pathlib import Path
import subprocess
import unicodedata
import re

from finetune import sha
from intent_classifier import validate_fixture, fixture as original_fixture, run as run_classifier

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-intent-challenge-v1"


def normalize(q):
    return " ".join(re.sub(r"[^a-z0-9]+"," ","".join(c for c in unicodedata.normalize("NFKD",q).lower() if not unicodedata.combining(c))).split())


def shingles(q):
    s=" "+normalize(q)+" "
    return {s[i:i+3] for i in range(len(s)-2)}


def nearest_overlap(question,training):
    target=shingles(question)
    if not target or not training:
        raise ValueError("Empty similarity input")
    ranked=[]
    for i,r in enumerate(training):
        source=shingles(r["question"])
        ranked.append((len(target & source)/len(target | source),i))
    similarity,index=max(ranked,key=lambda pair:(pair[0],-pair[1]))
    return {"trainingIndex":index,"similarity":round(similarity,6),"sameLabel":None}


def validate_challenge(raw,original):
    if not isinstance(raw,dict) or set(raw)!={"schema","original","challenge"} or raw["schema"]!="financeos-intent-challenge-fixture-v1" or raw["original"]!=original:
        raise ValueError("Original fixture changed")
    validate_fixture(original)
    rows=raw["challenge"]
    labels=original["labels"]
    if not isinstance(rows,list) or len(rows)!=60:
        raise ValueError("Wrong challenge count")
    prior=original["trainExpanded"]+original["validation"]+original["evaluation"]
    seen={normalize(r["question"]) for r in prior}
    for r in rows:
        if not isinstance(r,dict) or set(r)!={"question","label","baseline"} or not isinstance(r["question"],str) or not 1<=len(r["question"])<=300 or r["label"] not in labels or r["baseline"] not in labels:
            raise ValueError("Invalid challenge row")
        key=normalize(r["question"])
        if not key or key in seen:
            raise ValueError("Duplicate challenge question")
        seen.add(key)
    if any(sum(r["label"]==label for r in rows)!=4 for label in labels):
        raise ValueError("Unbalanced challenge")
    return rows


def load():
    original,manifest=original_fixture()
    result=subprocess.run(["node",str(ROOT/"scripts/build-ai-intent-challenge.mjs")],
                          cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not result.stdout or len(result.stdout)>1024*1024:
        raise ValueError("Invalid challenge bytes")
    rows=validate_challenge(json.loads(result.stdout),original)
    fingerprint=sha(json.dumps(rows,ensure_ascii=False,separators=(",",":")).encode())
    return original,manifest,rows,fingerprint


def run(model, *, validation_policy=None):
    original,manifest,rows,fingerprint=load()
    result=run_classifier(model,fixture_loader=lambda:(original,manifest),extra_evaluation=lambda:rows,validation_policy=validation_policy)
    result["schema"]=SCHEMA
    result["challengeDataset"]={"count":60,"sha256":fingerprint,"trainingEligible":False,"independentReview":False}
    overlap=[]
    for r in rows:
        m=nearest_overlap(r["question"],original["trainExpanded"])
        m["sameLabel"]=original["trainExpanded"][m["trainingIndex"]]["label"]==r["label"]
        overlap.append(m)
    result["challengeOverlap"]={"method":"normalized character trigram Jaccard; diagnostic only",
        "mean":sum(r["similarity"] for r in overlap)/len(overlap),
        "maximum":max(r["similarity"] for r in overlap),"rows":overlap}
    result["limitations"]=[
        "60 new balanced internally authored challenge questions, fixed before this run, not independently reviewed or blind.",
        "Original 30/120 training and 15 validation/30 retrospective evaluation rows unchanged; challenge excluded from fitting.",
        "Near-duplicate similarity is a lexical diagnostic, not proof of semantic independence.",
        "No threshold fitting, promotion, model/tool execution in production or private inputs."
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
