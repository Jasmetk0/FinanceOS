"""Offline Qwen metric selector pilot. No production authorization."""
import argparse
import json
from pathlib import Path
import subprocess

from finetune import parse_rows, sha
from evidence_transfer_pilot import run_experiment
from structured_pilot import unique_object

ROOT=Path(__file__).resolve().parents[1]
SCRIPT=ROOT/"scripts/build-ai-metric-selection-pilot.mjs"
SCHEMA="financeos-metric-selection-pilot-v1"
COUNTS={"train":32,"validation":8,"evaluation":16}


def bridge(action,payload=None):
    raw=None if payload is None else json.dumps(payload,ensure_ascii=False,allow_nan=False).encode("utf-8")
    result=subprocess.run(["node",str(SCRIPT),action],cwd=ROOT,input=raw,
                          stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not result.stdout or len(result.stdout)>1024*1024:
        raise ValueError("Invalid selector bridge output")
    return json.loads(result.stdout)


def corpus():
    raw=bridge("fixture")
    if set(raw)!=set(COUNTS):
        raise ValueError("Invalid splits")
    manifest={"schema":"financeos-metric-selection-fixture-v1","syntheticOnly":True}
    rows,meta={},{}
    for split,count in COUNTS.items():
        pairs=raw[split]
        if len(pairs)!=count or any(set(p)!={"row","meta"} for p in pairs):
            raise ValueError("Wrong fixture count")
        rows[split],meta[split]=[p["row"] for p in pairs],[p["meta"] for p in pairs]
        data="".join(json.dumps(r,ensure_ascii=False)+"\n" for r in rows[split]).encode("utf-8")
        manifest[split]={"count":count,"sha256":sha(data)}
        rows[split]=parse_rows(data,manifest[split])
    return manifest,rows,meta


def render_report(result):
    batch=[]
    for row in result["observations"]:
        for mode in ("base","adapter"):
            output=row[mode]
            selection=None
            if output["stopped"]:
                try:
                    candidate=json.loads(output["content"],object_pairs_hook=unique_object)
                    if isinstance(candidate,dict):
                        selection=candidate
                except (ValueError,TypeError):
                    pass
            batch.append({"id":row["id"],"mode":mode,"selection":selection})
    rendered=bridge("render",batch)
    if len(rendered)!=len(batch):
        raise ValueError("Wrong rendered count")
    for i,entry in enumerate(rendered):
        original=batch[i]
        if (entry["id"],entry["mode"])!=(original["id"],original["mode"]):
            raise ValueError("Wrong rendered order")
        answer=result["observations"][i//2][entry["mode"]]
        answer["selectionAccepted"]=entry["accepted"]
        answer["exactSelection"]=entry["exactSelection"]
        answer["rendered"]=entry["rendered"]
        # The old runner's numericMatch for a fixed marker is vacuous.
        answer.pop("numericMatch",None)
        # The legacy normalized summary check may accept whitespace around
        # the marker; strict renderer acceptance remains authoritative.
        if entry["exactSelection"] and not answer["exactExpected"]:
            raise ValueError("Strict selection contradicts target diagnostics")
    groups={"all":result["observations"],
            "missing":[r for r in result["observations"] if r["missingValue"]],
            "available":[r for r in result["observations"] if not r["missingValue"]]}
    for family in ("budget","portfolio","position","goal"):
        groups[family]=[r for r in result["observations"] if r["family"]==family]
    result["totals"]={mode:{metric:sum(r[mode][metric] for r in groups["all"])
                            for metric in ("stopped","selectionAccepted","exactSelection")}
                      for mode in ("base","adapter")}
    result["breakdown"]={name:{"count":len(rows),**{mode:{metric:sum(r[mode][metric] for r in rows)
                           for metric in ("selectionAccepted","exactSelection")}
                           for mode in ("base","adapter")}} for name,rows in groups.items()}
    result["limitations"]=[
        "Fixed value-free catalog and known stable semantic IDs; task families recur.",
        "Fresh evaluation indices and wording, but not independent holdout; related templates and repeated prompts may occur.",
        "A valid wrong selection can omit relevant facts or return unrelated facts. Exact selection is a narrow fixture metric.",
        "Rendered values and status come only from canonical findings, with source caveats, at displayed precision; no generated amounts.",
        "Synthetic development only; no reviewed corpus, production integration or deployment."
    ]
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--output",required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    result=run_experiment(args.model,args.output,"qwen25",corpus_fn=corpus,schema=SCHEMA,context_limit=768)
    print(json.dumps(render_report(result),ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
