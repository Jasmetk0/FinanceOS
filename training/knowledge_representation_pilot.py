"""Matched Qwen synthetic knowledge representation pilot; no deployment."""
import argparse
import json
from pathlib import Path
import subprocess

from finetune import parse_rows, sha
from evidence_transfer_pilot import run_experiment

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-knowledge-representation-pilot-v1"
ARMS=("text","structured")
COUNTS={"train":32,"validation":8,"evaluation":16}


def corpus(arm):
    if arm not in ARMS:
        raise ValueError("Invalid arm")
    output=subprocess.run(["node",str(ROOT/"scripts/build-ai-knowledge-pilot.mjs"),arm],
                          cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not output.stdout or len(output.stdout)>1024*1024:
        raise ValueError("Invalid fixed fixture size")
    raw=json.loads(output.stdout)
    if set(raw)!=set(COUNTS):
        raise ValueError("Wrong fixture splits")
    manifest={"schema":"financeos-knowledge-representation-fixture-v1","syntheticOnly":True}
    rows,meta={},{}
    for split,count in COUNTS.items():
        pairs=raw[split]
        if len(pairs)!=count or any(set(pair)!={"row","meta"} for pair in pairs):
            raise ValueError("Wrong fixed fixture count")
        rows[split],meta[split]=[p["row"] for p in pairs],[p["meta"] for p in pairs]
        encoded="".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows[split]).encode("utf-8")
        manifest[split]={"count":count,"sha256":sha(encoded)}
        rows[split]=parse_rows(encoded,manifest[split])
    return manifest,rows,meta


def breakdown(observations):
    if len(observations)!=COUNTS["evaluation"]:
        raise ValueError("Wrong evaluation count")
    groups={family:[r for r in observations if r["family"]==family]
            for family in ("budget","portfolio","position","goal")}
    if any(len(group)!=4 for group in groups.values()):
        raise ValueError("Wrong family count")
    groups["missing"]=[r for r in observations if r["missingValue"]]
    groups["available"]=[r for r in observations if not r["missingValue"]]
    if len(groups["missing"])!=5 or len(groups["available"])!=11:
        raise ValueError("Wrong availability contrast")
    return {name:{"count":len(group),**{
        mode:{metric:sum(row[mode][metric] for row in group)
              for metric in ("validFormat","exactEvidence","numericMatch","exactExpected")}
        for mode in ("base","adapter")}} for name,group in groups.items()}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--output",required=True)
    parser.add_argument("--arm",choices=ARMS,required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    result=run_experiment(args.model,args.output,"qwen25",corpus_fn=lambda:corpus(args.arm),
                          schema=SCHEMA,context_limit=768)
    result["arm"]=args.arm
    result["breakdown"]=breakdown(result["observations"])
    result["limitations"]=[
        "Same actual deterministic FinanceOS projectors and fixed synthetic inputs in both arms.",
        "Same facts, labels, IDs, targets, ordering and settings; training and inference serialization both differ.",
        "Fixed subsets of structured facts omit full source caveats; pilot only, not approved production payload.",
        "Stable semantic source IDs and recurring question families can permit shortcut learning.",
        "One seed; lexical exactness is not semantic accuracy. No reviewed corpus, independent holdout or deployment."
    ]
    print(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
