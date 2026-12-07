"""Explicit local LoRA workflow: preflight, train, evaluate, then stop for review."""
import argparse
import contextlib
import json
from pathlib import Path
import shutil
import stat
import subprocess
import sys
from types import SimpleNamespace

import finetune as ft
import training_sweep as sweep
import evaluate_sweep as evaluation
import select_sweep as selection

SCHEMA = "financeos-local-training-workflow-v1"


def separate(a, b):
    return a != b and a not in b.parents and b not in a.parents


def paths(model, workspace, fresh=False):
    base = Path(model).resolve(strict=True)
    root = Path(workspace).resolve()
    if not base.is_dir() or not separate(base, root) or not root.parent.is_dir():
        raise ValueError("Use separate local base model and workspace directories")
    if fresh and root.exists():
        raise ValueError("Workspace must be new")
    if not fresh and not root.is_dir():
        raise ValueError("Missing workspace")
    return base, root


def preflight(args, base, review_path):
    raw_review = sweep.read_review(review_path)
    dataset, review, _ = ft.load_reviewed_corpus(review_path)
    plans = sweep.sweep_plans(review["datasetHash"], args.device, args.max_length, args.seed)
    # All variants use the same tokenizer, context and method. The baseline
    # preflight covers those checks, not peak memory or runtime compatibility.
    opts = ft.apply_training_plan(SimpleNamespace(model=base, review=review_path), plans[0]["plan"])
    diagnostic = ft.preflight(opts)
    ft.require_plan_review(plans[0]["plan"], diagnostic["review"])
    if diagnostic["dataset"] != dataset or diagnostic["readyByReview"] is not True:
        raise ValueError("Preflight corpus differs")
    if diagnostic["weightsLoaded"] is not False or diagnostic["weightsModified"] is not False:
        raise ValueError("Unexpected preflight weight state")
    _, config, base_files = ft.local_model_info(base)
    if diagnostic["baseFiles"] != base_files or diagnostic["modelType"] != config["model_type"]:
        raise ValueError("Preflight base identity differs")
    if sweep.read_review(review_path) != raw_review:
        raise ValueError("Review changed during preflight")
    return {"schema": SCHEMA, "stage": "preflight", "dataset": dataset,
            "reviewHash": review["reviewHash"], "reviewFileSha256": ft.sha(raw_review),
            "plans": plans, "diagnostics": diagnostic,
            "holdoutUsed": False, "deployable": False}


def fixed_child(root, name, must_exist=True):
    path = root / name
    if path.is_symlink() or path.resolve(strict=must_exist).parent != root:
        raise ValueError("Unexpected workspace path")
    return path


def publish(path, payload):
    if path.exists() or path.is_symlink():
        raise ValueError("Completion marker already exists")
    temp = path.with_name("." + path.name + ".tmp")
    sweep.write_json(temp, payload)
    temp.replace(path)


def start(args):
    base, root = paths(args.model, args.workspace, fresh=True)
    raw = sweep.read_review(args.review)
    root.mkdir(exist_ok=False)
    frozen = fixed_child(root, "training-review.json", False)
    with frozen.open("xb") as stream:
        stream.write(raw)
    plan = preflight(args, base, frozen)
    if sweep.read_review(frozen) != raw:
        raise ValueError("Review changed")
    publish(root / "preflight.json", plan)
    training = fixed_child(root, "training", False)
    # Existing stage performs its own review, model identity and file checks.
    with contextlib.redirect_stdout(sys.stderr):
        result = sweep.run(SimpleNamespace(model=base, output=training, review=frozen,
                                           device=args.device, max_length=args.max_length, seed=args.seed))
    if (result["dataset"] != plan["dataset"] or result["reviewHash"] != plan["reviewHash"] or
            result["reviewFileSha256"] != plan["reviewFileSha256"] or result["variants"] != plan["plans"] or
            result["baseFiles"] != plan["diagnostics"]["baseFiles"] or sweep.read_review(frozen) != raw):
        raise ValueError("Training differs from preflight")
    return benchmark(args, base, root)


def benchmark(args, base, root):
    training = fixed_child(root, "training")
    plan, plan_hash = evaluation.bounded_json(fixed_child(root, "preflight.json"), 2 * 1024 * 1024)
    if plan["schema"] != SCHEMA or plan["stage"] != "preflight" or plan["holdoutUsed"] is not False or plan["deployable"] is not False:
        raise ValueError("Invalid preflight manifest")
    frozen = fixed_child(root, "training-review.json")
    raw = sweep.read_review(frozen)
    if ft.sha(raw) != plan["reviewFileSha256"]:
        raise ValueError("Workspace review differs")
    checked = evaluation.checked_sweep(base, training)
    source_hash, plans, reports, metrics = checked
    if (plans != plan["plans"] or any(r["dataset"] != plan["dataset"] or
            r["review"]["reviewHash"] != plan["reviewHash"] or r["baseFiles"] != plan["diagnostics"]["baseFiles"]
            for r in reports)):
        raise ValueError("Training differs from preflight")
    dest = fixed_child(root, "evaluation", False)
    reviewed = fixed_child(root, "reviewed", False)
    marker = fixed_child(root, "awaiting-review.json", False)
    if any(p.exists() or p.is_symlink() for p in (dest, reviewed, marker)):
        raise ValueError("Evaluation already exists; preserve partial artifacts")
    result = evaluation.run(SimpleNamespace(model=base, sweep=training, output=dest, device=args.device))
    if result["sourceManifestSha256"] != source_hash or result["holdoutUsed"] is not False or result["complete"] is not True:
        raise ValueError("Evaluation differs from training")
    if evaluation.checked_sweep(base, training) != checked or sweep.read_review(frozen) != raw:
        raise ValueError("Workspace training inputs changed")
    if evaluation.bounded_json(root / "preflight.json", 2 * 1024 * 1024)[1] != plan_hash:
        raise ValueError("Preflight changed")
    # Copy original bundles, never generate or pre-approve semantic verdicts.
    reviewed.mkdir(exist_ok=False)
    for variant in plans:
        name = variant["id"]
        original = fixed_child(dest, name)
        target = reviewed / name
        target.mkdir(exist_ok=False)
        for file in ("base-bundle.json", "adapter-bundle.json"):
            source = fixed_child(original, file)
            if not stat.S_ISREG(source.stat().st_mode) or source.stat().st_size > 512 * 1024:
                raise ValueError("Invalid original bundle")
            with source.open("rb") as src, (target / file).open("xb") as dst:
                shutil.copyfileobj(src, dst, length=65536)
    _, eval_hash = evaluation.bounded_json(dest / "manifest.json", 2 * 1024 * 1024)
    payload = {"schema": SCHEMA, "stage": "awaiting-manual-review", "preflightSha256": plan_hash,
               "trainingManifestSha256": source_hash, "evaluationManifestSha256": eval_hash,
               "variants": [p["id"] for p in plans], "semanticReviewRequired": True,
               "holdoutUsed": False, "selection": None, "deployable": False}
    publish(marker, payload)
    return payload


def finish(args):
    base, root = paths(args.model, args.workspace)
    marker, _ = evaluation.bounded_json(fixed_child(root, "awaiting-review.json"), 64 * 1024)
    if (marker["schema"] != SCHEMA or marker["stage"] != "awaiting-manual-review" or
            marker["holdoutUsed"] is not False or marker["deployable"] is not False):
        raise ValueError("Missing manual review boundary")
    plan, plan_hash = evaluation.bounded_json(fixed_child(root, "preflight.json"), 2 * 1024 * 1024)
    if plan_hash != marker["preflightSha256"]:
        raise ValueError("Preflight identity changed")
    result = selection.run(SimpleNamespace(model=base, sweep=fixed_child(root, "training"),
                                           evaluation=fixed_child(root, "evaluation"), reviewed=fixed_child(root, "reviewed")))
    if (result["sourceManifestSha256"] != marker["trainingManifestSha256"] or
            result["evaluationManifestSha256"] != marker["evaluationManifestSha256"] or
            result["holdoutUsed"] is not False or result["deployable"] is not False):
        raise ValueError("Review does not match workflow")
    # Read-only: repeated checks may reflect updated human reviews.
    return {"schema": SCHEMA, "stage": "development-recommendation", "recommendation": result,
            "holdoutUsed": False, "deployable": False}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for action in ("preflight", "start", "evaluate", "review"):
        p = commands.add_parser(action)
        p.add_argument("--model", required=True)
        if action in ("preflight", "start"):
            p.add_argument("--review", required=True)
            p.add_argument("--max-length", type=int, default=4096)
            p.add_argument("--seed", type=int, default=42)
        if action != "review":
            p.add_argument("--device", choices=["cpu", "cuda"], required=True)
        if action != "preflight":
            p.add_argument("--workspace", required=True)
        if action == "start":
            p.add_argument("--train-confirmed", action="store_true", required=True)
        if action in ("start", "evaluate"):
            p.add_argument("--synthetic-offline-confirmed", action="store_true", required=True)
    args = parser.parse_args(argv)
    try:
        if args.action == "preflight":
            result = preflight(args, Path(args.model).resolve(strict=True), Path(args.review).resolve(strict=True))
        elif args.action == "start":
            result = start(args)
        elif args.action == "evaluate":
            result = benchmark(args, *paths(args.model, args.workspace))
        else:
            result = finish(args)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2))
        return 0
    except (ValueError, OSError, RuntimeError, TypeError, KeyError, IndexError, ImportError, subprocess.SubprocessError) as exc:
        print("Workflow stopped: " + type(exc).__name__ + ". Preserve partial artifacts; check the last completed stage.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
