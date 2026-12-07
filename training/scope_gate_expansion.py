"""Matched scope-gate expansion experiment; original router and test splits unchanged."""
import argparse
import json
from pathlib import Path
import subprocess

from finetune import sha
from intent_challenge import normalize
from intent_scope_gate import run as run_gate

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-scope-gate-expansion-v1"


def validate_extra(raw,original,challenge):
    if not isinstance(raw,dict) or set(raw)!={"schema","added"} or raw["schema"]!="financeos-scope-gate-training-v1":
        raise ValueError("Invalid training expansion")
    rows=raw["added"]
    if not isinstance(rows,list) or len(rows)!=48:
        raise ValueError("Wrong expansion size")
    prior=original["trainExpanded"]+original["validation"]+original["evaluation"]+challenge
    seen={normalize(r["question"]) for r in prior}
    for r in rows:
        if not isinstance(r,dict) or set(r)!={"question","label"} or r["label"] not in ("clarify","unsupported") or not isinstance(r["question"],str) or not 1<=len(r["question"])<=300:
            raise ValueError("Invalid training example")
        key=normalize(r["question"])
        if not key or key in seen:
            raise ValueError("Duplicate or leaked question")
        seen.add(key)
    if any(sum(r["label"]==label for r in rows)!=24 for label in ("clarify","unsupported")):
        raise ValueError("Unbalanced expansion")
    return rows


def load_extra(original,challenge):
    result=subprocess.run(["node",str(ROOT/"scripts/build-ai-scope-gate-training.mjs")],
                          cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not result.stdout or len(result.stdout)>1024*1024:
        raise ValueError("Invalid fixture bytes")
    rows=validate_extra(json.loads(result.stdout),original,challenge)
    return rows,{"count":48,"sha256":sha(json.dumps(rows,ensure_ascii=False,separators=(",",":")).encode()),
                 "trainingOnly":True,"expandedGateCount":168,"routerCount":120,
                 "classCounts":{"supported":104,"clarify":32,"unsupported":32}}


def run(model):
    result=run_gate(model,gate_training_loader=load_extra)
    result["schema"]=SCHEMA
    result["limitations"]=[
        "Same frozen Qwen checkpoint, router, validation margin, and test questions as prior experiments.",
        "Only gate training expands: 48 authored examples after prior measurements, no evaluation examples included.",
        "Both gates use inverse-frequency weighting and identical optimization settings, but class weights change with class counts.",
        "Retrospective internal development comparison, not independent holdout or calibrated safety.",
        "No private data, automatic tool authorization, production integration or deployment."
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
