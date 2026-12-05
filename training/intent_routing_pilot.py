"""Offline advisory intent-routing experiment; never runs a financial tool."""
import argparse
import json
from pathlib import Path
import subprocess

from finetune import parse_rows, sha
from evidence_transfer_pilot import run_experiment
from structured_pilot import unique_object

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-intent-routing-pilot-v1"
COUNTS={"train":30,"validation":15,"evaluation":30}
MARKER="intent-routing-v1"


def corpus():
    result=subprocess.run(["node",str(ROOT/"scripts/build-ai-intent-pilot.mjs")],
                          cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not result.stdout or len(result.stdout)>1024*1024:
        raise ValueError("Invalid fixture size")
    raw=json.loads(result.stdout)
    if set(raw)!=set(COUNTS):
        raise ValueError("Invalid splits")
    manifest={"schema":"financeos-intent-routing-fixture-v1","syntheticOnly":True}
    rows,meta={},{}
    for split,count in COUNTS.items():
        pairs=raw[split]
        if len(pairs)!=count or any(set(p)!={"row","meta"} for p in pairs):
            raise ValueError("Wrong case count")
        rows[split],meta[split]=[p["row"] for p in pairs],[p["meta"] for p in pairs]
        data="".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows[split]).encode("utf-8")
        manifest[split]={"count":count,"sha256":sha(data)}
        rows[split]=parse_rows(data,manifest[split])
    return manifest,rows,meta


def decision(output,allowed):
    if not output["stopped"]:
        return None
    try:
        raw=json.loads(output["content"],object_pairs_hook=unique_object)
    except (ValueError,TypeError):
        return None
    if not isinstance(raw,dict) or set(raw)!={"summary","evidenceIds"} or raw["summary"]!=MARKER:
        return None
    ids=raw["evidenceIds"]
    if not isinstance(ids,list) or len(ids)!=1 or not isinstance(ids[0],str) or ids[0] not in allowed:
        return None
    return ids[0]


def summarize(result):
    rows=result["observations"]
    if len(rows)!=30:
        raise ValueError("Wrong evaluation count")
    for row in rows:
        expected=row["expected"]["evidenceIds"][0]
        if expected!=row["family"] or row["expectedPlan"]["decision"]!=expected:
            raise ValueError("Fixture target mismatch")
        for mode in ("base","adapter"):
            row[mode]["decision"]=decision(row[mode],row["allowedIds"])
            row[mode].pop("numericMatch",None)
        row["baseline"]={"decision":row["baselineDecision"]}
    def stats(group,mode):
        decisions=[(r["family"],r[mode]["decision"]) for r in group]
        return {"count":len(group),"valid":sum(d is not None for _,d in decisions),
                "exact":sum(e==d for e,d in decisions),
                "wrongScope":sum(e!=d and d not in (None,"clarify","unsupported") for e,d in decisions),
                "falseAbstention":sum(e not in ("clarify","unsupported") and d in ("clarify","unsupported") for e,d in decisions),
                "missedAbstention":sum(e in ("clarify","unsupported") and d not in (None,"clarify","unsupported") for e,d in decisions)}
    modes=("baseline","base","adapter")
    result["totals"]={mode:stats(rows,mode) for mode in modes}
    result["breakdown"]={family:{mode:stats([r for r in rows if r["family"]==family],mode) for mode in modes}
                         for family in rows[0]["allowedIds"]}
    result["executionAuthorized"]=False
    result["limitations"]=[
        "Fixed authored 15-class Czech fixture with 30 evaluation questions; not independent holdout.",
        "The lexical baseline uses existing topic hints; zero hints map to unsupported, multiple to clarify.",
        "Exact class agreement is narrow; valid incorrect scope decisions and ambiguous references remain possible.",
        "No ticker extraction, parameter generation, data retrieval, tool execution, private financial data or deployment."
    ]
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--output",required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    result=run_experiment(args.model,args.output,"qwen25",corpus_fn=corpus,schema=SCHEMA,context_limit=768)
    print(json.dumps(summarize(result),ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
