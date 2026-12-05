"""Read-only validation and paired analysis of the evidence-transfer pilots.

Lexical diagnostics never authorize training or substitute for human review.
"""
import argparse
import json
import math
from pathlib import Path
import sys
import unicodedata

import evidence_transfer_pilot as pilot
from pretrained_pilot import MODEL, REVISION, WEIGHTS_SHA256
from structured_pilot import QWEN_MODEL, QWEN_REVISION, QWEN_SHA256, unique_object
from finetune import sha

SCHEMA = "financeos-evidence-transfer-analysis-v1"
REVIEW = "financeos-evidence-transfer-review-v1"
MAX_BYTES = 512 * 1024
CHECKPOINTS = {"smollm2": (MODEL, REVISION, WEIGHTS_SHA256),
               "qwen25": (QWEN_MODEL, QWEN_REVISION, QWEN_SHA256)}
MODES = ("base", "adapter")
METRICS = ("stopped", "validFormat", "exactEvidence", "numericMatch", "exactExpected")


def read(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError("Invalid report size")
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError("Nonfinite JSON")))


def identity(obj):
    return sha(json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8"))


def finite(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def count(value):
    return type(value) is int and value >= 0


def totals(rows):
    return {mode: {k: sum(row[mode][k] for row in rows) for k in METRICS} for mode in MODES}


def checked_report(raw, checkpoint):
    manifest, cases, metadata = pilot.corpus()
    if not isinstance(raw, dict) or raw.get("schema") != pilot.SCHEMA:
        raise ValueError("Invalid transfer report")
    if tuple(raw.get(k) for k in ("model", "revision", "weightsSha256")) != CHECKPOINTS[checkpoint]:
        raise ValueError("Wrong pinned checkpoint")
    for key, expected in {"syntheticOnly": True, "reviewedCorpus": False, "baseFilesUnchanged": True,
                          "adapterReloaded": True, "semanticQualityMeasured": False,
                          "holdoutUsed": False, "deployable": False}.items():
        if raw.get(key) is not expected:
            raise ValueError("Invalid pilot boundary")
    config = {"device":"cpu","method":"lora","dtype":"float32","epochs":3,"rank":8,"learningRate":0.001,
              "seed":42,"contextLimit":512,"targetModules":["q_proj","v_proj"],"quantization":None}
    if raw.get("dataset") != manifest or raw.get("configuration") != config:
        raise ValueError("Different corpus or configuration")
    if (not count(raw["trainableParameters"]) or not count(raw["totalParameters"]) or
            not 0 < raw["trainableParameters"] < raw["totalParameters"] or
            not finite(raw["validationLossBefore"]) or not finite(raw["trainingSeconds"]) or
            (raw["peakProcessRssKiB"] is not None and not count(raw["peakProcessRssKiB"]))):
        raise ValueError("Invalid training metrics")
    if not isinstance(raw["epochs"], list) or len(raw["epochs"]) != 3:
        raise ValueError("Invalid epochs")
    for i, epoch in enumerate(raw["epochs"], 1):
        if set(epoch) != {"epoch","trainLoss","validationLoss"} or type(epoch["epoch"]) is not int or epoch["epoch"] != i or not all(finite(epoch[k]) for k in ("trainLoss","validationLoss")):
            raise ValueError("Invalid epoch metrics")
    versions = raw["versions"]
    if not isinstance(versions, dict) or set(versions) != {"torch","transformers","peft"} or not all(isinstance(v,str) and 0 < len(v) <= 80 for v in versions.values()):
        raise ValueError("Invalid version metadata")
    rows = raw["observations"]
    if not isinstance(rows, list) or len(rows) != len(cases["evaluation"]):
        raise ValueError("Wrong case count")
    for i, (row, example, meta) in enumerate(zip(rows,cases["evaluation"],metadata["evaluation"])):
        expected = json.loads(example["messages"][1]["content"])
        fixed = {"id":f"transfer-{i+1}","prompt":example["messages"][0]["content"],"expected":expected,**meta}
        if not isinstance(row,dict) or set(row) != set(fixed)|set(MODES) or any(row[k]!=v for k,v in fixed.items()):
            raise ValueError("Altered case or evidence")
        for mode in MODES:
            answer=row[mode]
            if (not isinstance(answer,dict) or set(answer)!={"content","stopped","latencyMs",*METRICS} or
                not isinstance(answer["content"],str) or len(answer["content"])>65536 or
                type(answer["stopped"]) is not bool or not count(answer["latencyMs"])):
                raise ValueError("Invalid output")
            result=pilot.diagnostics(answer,expected,meta)
            if any(type(answer[k]) is not bool or answer[k]!=v for k,v in result.items()):
                raise ValueError("Forged lexical metric")
    computed=totals(rows)
    if raw.get("totals")!=computed:
        raise ValueError("Forged totals")
    return raw


def template(report):
    return {"schema":REVIEW,"reportHash":identity(report),"cases":[
        {"id":r["id"],"mode":mode,"verdict":"pending","note":""}
        for r in report["observations"] for mode in MODES]}


def review_report(report, review):
    expected=template(report)
    if not isinstance(review,dict) or set(review)!=set(expected) or review["schema"]!=REVIEW or review["reportHash"]!=expected["reportHash"] or not isinstance(review["cases"],list) or len(review["cases"])!=len(expected["cases"]):
        raise ValueError("Review does not match exact report")
    decisions={}
    for row, fixed in zip(review["cases"],expected["cases"]):
        if not isinstance(row,dict) or set(row)!=set(fixed) or row["id"]!=fixed["id"] or row["mode"]!=fixed["mode"]:
            raise ValueError("Review case mismatch")
        note=row["note"]
        if not isinstance(note,str) or len(note)>500 or any(unicodedata.category(c) in ("Cc","Cf","Cs") for c in note):
            raise ValueError("Invalid review note")
        verdict=row["verdict"]
        if verdict not in ("pending","pass","fail","critical-failure","technical-failure"):
            raise ValueError("Invalid verdict")
        answer=report["observations"][int(row["id"].split("-")[1])-1][row["mode"]]
        if (verdict=="pass" and (not answer["validFormat"] or not answer["exactEvidence"])) or (verdict=="technical-failure" and answer["validFormat"]):
            raise ValueError("Verdict contradicts output contract")
        if verdict in ("fail","critical-failure","technical-failure") and not note.strip():
            raise ValueError("Failure requires note")
        decisions[(row["id"],row["mode"])]=verdict
    return decisions


def aggregate(rows, decisions):
    result={"count":len(rows),"lexical":totals(rows),"semantic":{}}
    for mode in MODES:
        counts={v:sum(decisions[(r["id"],mode)]==v for r in rows) for v in ("pending","pass","fail","critical-failure","technical-failure")}
        result["semantic"][mode]={**counts,"passRatePct":None if counts["pending"] else 100*counts["pass"]/len(rows)}
    result["paired"]={"improved":0,"regressed":0,"bothPass":0,"bothFail":0,"pending":0}
    for r in rows:
        a,b=(decisions[(r["id"],m)] for m in MODES)
        key="pending" if "pending" in (a,b) else "bothPass" if a==b=="pass" else "regressed" if a=="pass" else "improved" if b=="pass" else "bothFail"
        result["paired"][key]+=1
    return result


def compare(smollm2,qwen25,smol_review=None,qwen_review=None):
    results=[]
    for checkpoint,report,review in (("smollm2",smollm2,smol_review),("qwen25",qwen25,qwen_review)):
        report=checked_report(report,checkpoint)
        review=template(report) if review is None else review
        decisions=review_report(report,review)
        rows=report["observations"]
        results.append({"checkpoint":checkpoint,"model":report["model"],"reportHash":identity(report),
                        "reviewHash":identity(review),"overall":aggregate(rows,decisions),
                        "families":{family:aggregate([r for r in rows if r["family"]==family],decisions) for family in pilot.FAMILIES},
                        "trainingSeconds":report["trainingSeconds"],"peakProcessRssKiB":report["peakProcessRssKiB"],
                        "trainableParameters":report["trainableParameters"],
                        "needsReview":[{"id":r["id"],"mode":m} for r in rows for m in MODES if decisions[(r["id"],m)]=="pending"]})
    return {"schema":SCHEMA,"runs":results,"complete":all(not r["needsReview"] for r in results),
            "holdoutUsed":False,"deployable":False,"selection":None,
            "limitations":["Report contents and review hashes are not authenticated runtime provenance.",
                           "Lexical diagnostics and manual judgments are distinct; no automatic semantic pass.",
                           "Same authored families across splits, no independent generalization.",
                           "No ranking by cross-tokenizer loss or unpaired wall-clock measurements."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="action",required=True)
    t=sub.add_parser("review-template")
    t.add_argument("--checkpoint",choices=list(CHECKPOINTS),required=True)
    t.add_argument("--report",required=True)
    c=sub.add_parser("compare")
    for key in ("smollm2","qwen25"):
        c.add_argument("--"+key,required=True)
        c.add_argument("--"+key+"-review")
    args=parser.parse_args()
    try:
        if args.action=="review-template":
            result=template(checked_report(read(args.report),args.checkpoint))
        else:
            result=compare(read(args.smollm2),read(args.qwen25),
                           read(args.smollm2_review) if args.smollm2_review else None,
                           read(args.qwen25_review) if args.qwen25_review else None)
        print(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False))
        return 0
    except (ValueError,OSError,TypeError,KeyError,IndexError,OverflowError) as exc:
        print("Transfer analysis rejected: "+type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
