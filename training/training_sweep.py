"""Fixed, offline, sequential LoRA development sweep. Never uses the holdout."""
import argparse
import json
import math
from pathlib import Path
import subprocess
import sys
import time

from finetune import ROOT, PLAN_SCHEMA, parse_training_plan, load_reviewed_corpus, local_model_info, sha
from verify_model_files import verify_model_files
from adapter_runtime import bridge

SCHEMA = "financeos-lora-sweep-v1"
VARIANTS = (
    ("baseline", {}),
    ("lower-learning-rate", {"learningRate": 0.00005}),
    ("higher-rank", {"rank": 16}),
    ("second-epoch", {"epochs": 2}),
)


def sweep_plans(dataset_hash, device, max_length=4096, seed=42):
    baseline = {"method": "lora", "device": device, "dtype": "float32", "epochs": 1,
                "rank": 8, "learningRate": 0.0001, "maxLength": max_length, "seed": seed}
    return [{"id": name, "plan": parse_training_plan({"schema": PLAN_SCHEMA, "datasetHash": dataset_hash,
                                                    "options": {**baseline, **changes}})}
            for name, changes in VARIANTS]


def read_review(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(256 * 1024 + 1)
    if not raw or len(raw) > 256 * 1024:
        raise ValueError("Invalid review size")
    return raw


def write_json(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write("\n")


def validate_run(report, variant, manifest, review, base_files, model_type, effective_context):
    o = variant["plan"]["options"]
    expected = {"device": o["device"], "method": "lora", "dtype": "float32", "epochs": o["epochs"],
                "rank": o["rank"], "learningRate": o["learningRate"], "seed": o["seed"],
                "contextLimit": effective_context, "targetModules": ["q_proj", "v_proj"], "quantization": None}
    if (report["dataset"] != manifest or report["review"] != review or report["baseFiles"] != base_files or
            report["baseModelType"] != model_type or report["configuration"] != expected):
        raise ValueError("Run differs from frozen sweep plan")
    # Existing strict Node validator rejects malformed results, unsupported methods and unbound configs.
    identity = bridge("check-training", report)
    epochs = report["epochs"]
    before, final = report["validationLossBefore"], epochs[-1]["validationLoss"]
    if not all(math.isfinite(x) and x >= 0 for x in (before, final)):
        raise ValueError("Invalid loss")
    return {"id": variant["id"], "options": o, "identity": identity,
            "versions": report["versions"], "hardware": report["hardware"],
            "validationLossBefore": before, "finalValidationLoss": final,
            "validationLossChange": final - before,
            "trainableParameters": report["trainableParameters"], "totalParameters": report["totalParameters"],
            "epochs": epochs, "semanticQualityMeasured": False}


def comparable_environment(a, b):
    # Free memory can vary; compare stable declared execution environment only.
    def stable(h):
        return {k: v for k, v in h.items() if k != "freeBytes"}
    return (a["versions"] == b["versions"] and stable(a["hardware"]) == stable(b["hardware"]) and
            math.isclose(a["validationLossBefore"], b["validationLossBefore"], rel_tol=1e-5, abs_tol=1e-6))


def run(args):
    base = Path(args.model).resolve(strict=True)
    output = Path(args.output).resolve()
    if output.exists() or not output.parent.is_dir() or output == base or base in output.parents:
        raise ValueError("Output must be a new separate directory")
    raw_review = read_review(args.review)
    # Copy only the explicitly supplied review; validate the immutable copy before any training.
    output.mkdir(exist_ok=False)
    frozen_review = output / "training-review.json"
    with frozen_review.open("xb") as stream:
        stream.write(raw_review)
    manifest, review, _ = load_reviewed_corpus(frozen_review)
    plans = sweep_plans(review["datasetHash"], args.device, args.max_length, args.seed)
    base, config, base_files = local_model_info(base)
    context = config.get("max_position_embeddings")
    if type(context) is not int or context < 2:
        raise ValueError("Missing context limit")
    effective = min(args.max_length, context)
    design = {"schema": SCHEMA, "dataset": manifest, "reviewHash": review["reviewHash"],
              "reviewFileSha256": sha(raw_review), "baseModelType": config["model_type"],
              "baseFiles": base_files, "effectiveContextLimit": effective, "variants": plans,
              "syntheticOnly": True, "holdoutUsed": False, "deployable": False}
    write_json(output / "design.json", design)
    completed = []
    for variant in plans:
        if read_review(frozen_review) != raw_review:
            raise ValueError("Frozen review changed")
        name, plan = variant["id"], variant["plan"]
        plan_file = output / (name + "-plan.json")
        write_json(plan_file, plan)
        directory = output / name
        started = time.monotonic()
        # Separate processes release memory between variants; no parallel GPU allocation,
        # no shell, no model downloads, no automatic retry or fallback.
        subprocess.run([sys.executable, str(ROOT / "training" / "finetune.py"), "train-plan",
                        "--plan-file", str(plan_file), "--model", str(base), "--review", str(frozen_review),
                        "--output", str(directory), "--train-confirmed"], cwd=ROOT, check=True,
                       stdout=sys.stderr)
        checked = verify_model_files(base, directory)
        if checked["configMatch"] != "matched" or read_review(frozen_review) != raw_review:
            raise ValueError("Unbound or changed run inputs")
        result = validate_run(checked["trainingReport"], variant, manifest, review, base_files,
                              config["model_type"], effective)
        result["elapsedSeconds"] = round(time.monotonic() - started, 3)
        if completed and not comparable_environment(completed[0], result):
            raise ValueError("Incomparable execution environment or baseline loss")
        completed.append(result)
        write_json(output / (name + "-metrics.json"), result)
        print("Completed " + name, file=sys.stderr, flush=True)
    if local_model_info(base)[2] != base_files or read_review(frozen_review) != raw_review:
        raise ValueError("Inputs changed during sweep")
    # Final manifest only when all four variants have verified reports.
    result = {**design, "complete": True, "runs": completed, "selection": None,
              "semanticQualityMeasured": False, "limitations": [
                  "Single seed and one-variable-at-a-time development design; not a statistical guarantee.",
                  "Loss is not answer correctness; run development benchmark and human review before choosing.",
                  "Only final epoch weights are saved. No automatic selection or holdout tuning.",
                  "Wall time includes subprocess initialization and file verification; not inference latency."]}
    temporary = output / ".manifest.json.tmp"
    write_json(temporary, result)
    temporary.replace(output / "manifest.json")
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    for action in ("plan", "run"):
        cmd = sub.add_parser(action)
        cmd.add_argument("--review", required=True)
        cmd.add_argument("--device", choices=["cpu", "cuda"], required=True)
        cmd.add_argument("--max-length", type=int, default=4096)
        cmd.add_argument("--seed", type=int, default=42)
        if action == "run":
            cmd.add_argument("--model", required=True)
            cmd.add_argument("--output", required=True)
            cmd.add_argument("--train-confirmed", action="store_true", required=True)
    args = parser.parse_args(argv)
    try:
        if args.action == "plan":
            manifest, review, _ = load_reviewed_corpus(args.review)
            result = {"schema": SCHEMA, "dataset": manifest, "reviewHash": review["reviewHash"],
                      "variants": sweep_plans(review["datasetHash"], args.device, args.max_length, args.seed),
                      "complete": False, "weightsModified": False, "holdoutUsed": False, "deployable": False}
        else:
            result = run(args)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
        return 0
    except (ValueError, OSError, RuntimeError, TypeError, KeyError, ImportError, subprocess.SubprocessError) as exc:
        print("Sweep failed: " + type(exc).__name__ + ". No complete manifest published; inspect local partial outputs.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
