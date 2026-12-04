"""Evaluate every completed LoRA sweep variant on the fixed development suite only."""
import argparse
import json
import math
from pathlib import Path
import subprocess
import sys
import time

from finetune import ROOT, local_model_info, load_reviewed_corpus, sha
from training_sweep import SCHEMA as SWEEP_SCHEMA, VARIANTS, sweep_plans, read_review, validate_run, comparable_environment, write_json
from verify_model_files import verify_model_files
from adapter_runtime import bridge

SCHEMA = "financeos-lora-sweep-evaluation-v1"


def bounded_json(path, limit):
    with Path(path).open("rb") as stream:
        raw = stream.read(limit + 1)
    if not raw or len(raw) > limit:
        raise ValueError("Invalid input size")
    return json.loads(raw.decode("utf-8")), sha(raw)


def checked_sweep(base, source):
    manifest, manifest_hash = bounded_json(source / "manifest.json", 2 * 1024 * 1024)
    if (manifest["schema"] != SWEEP_SCHEMA or manifest["complete"] is not True or
            manifest["syntheticOnly"] is not True or manifest["holdoutUsed"] is not False or
            manifest["deployable"] is not False or manifest["selection"] is not None or
            manifest["semanticQualityMeasured"] is not False):
        raise ValueError("Expected complete unselected training sweep")
    review_path = source / "training-review.json"
    review_bytes = read_review(review_path)
    dataset, review, _ = load_reviewed_corpus(review_path)
    _, config, base_files = local_model_info(base)
    if (sha(review_bytes) != manifest["reviewFileSha256"] or review["reviewHash"] != manifest["reviewHash"] or
            dataset != manifest["dataset"] or config["model_type"] != manifest["baseModelType"] or
            base_files != manifest["baseFiles"]):
        raise ValueError("Sweep input identities differ")
    options = manifest["variants"][0]["plan"]["options"]
    plans = sweep_plans(review["datasetHash"], options["device"], options["maxLength"], options["seed"])
    context = config["max_position_embeddings"]
    if type(context) is not int or context < 2:
        raise ValueError("Invalid model context")
    effective = min(options["maxLength"], context)
    if plans != manifest["variants"] or effective != manifest["effectiveContextLimit"] or len(manifest["runs"]) != len(plans):
        raise ValueError("Invalid sweep design")
    reports = []
    metrics = []
    for variant, declared in zip(plans, manifest["runs"]):
        name = variant["id"]
        directory = source / name
        if directory.resolve(strict=True).parent != source or directory.is_symlink():
            raise ValueError("Expected fixed adapter directory")
        observed = verify_model_files(base, directory)
        if observed["configMatch"] != "matched":
            raise ValueError("Unbound adapter configuration")
        report = observed["trainingReport"]
        result = validate_run(report, variant, dataset, review, base_files, config["model_type"], effective)
        elapsed = declared["elapsedSeconds"]
        if type(elapsed) not in (int, float) or not math.isfinite(elapsed) or elapsed < 0:
            raise ValueError("Invalid elapsed time")
        if {**result, "elapsedSeconds": elapsed} != declared:
            raise ValueError("Sweep metrics do not match verified report")
        if metrics and not comparable_environment(metrics[0], result):
            raise ValueError("Incomparable execution environment")
        reports.append(report)
        metrics.append(result)
    if read_review(review_path) != review_bytes or bounded_json(source / "manifest.json", 2 * 1024 * 1024)[1] != manifest_hash:
        raise ValueError("Sweep changed during verification")
    return manifest_hash, plans, reports, metrics


def checked_pair(directory, report, prompts, device, returncode):
    manifest, _ = bounded_json(directory / "manifest.json", 64 * 1024)
    base, _ = bounded_json(directory / "base-bundle.json", 512 * 1024)
    adapter, _ = bounded_json(directory / "adapter-bundle.json", 512 * 1024)
    expected_runtime = {"engine": "transformers-peft", "device": device, "dtype": "float32",
                        "maxNewTokens": 512, "decoding": "greedy-unconstrained"}
    if (manifest["suite"] != prompts["suite"] or manifest["fingerprint"] != prompts["fingerprint"] or
            manifest["caseCount"] != 40 or manifest["runtime"] != expected_runtime):
        raise ValueError("Unexpected development benchmark")
    # Canonical server validator binds training report, suite, original report hashes and review.
    comparison = bridge("compare-development", {"trainingReport": report, "manifest": manifest,
                                                 "base": base, "adapter": adapter})
    rows, totals = comparison["rows"], comparison["total"]
    if len(rows) != 40 or totals["cases"] != 40 or any(
            row[key] not in ("pending", "technical-failure")
            for row in rows for key in ("baseVerdict", "adapterVerdict")):
        raise ValueError("Unexpected pre-existing semantic review")
    technically_complete = totals["baseTechnical"] == totals["adapterTechnical"] == 0
    # The existing runner returns 1 for a published pair containing technical failures.
    # An exception, killed process or absent/malformed manifest is never a completed pair.
    if returncode != (0 if technically_complete else 1):
        raise ValueError("Runtime exit status does not match verified pair")
    result = {"identity": comparison["identity"], "manifestHash": comparison["manifestHash"],
              "baseReportHash": comparison["baseReportHash"], "adapterReportHash": comparison["adapterReportHash"],
              "caseCount": 40, "baseValidResponses": manifest["baseValidResponses"],
              "adapterValidResponses": manifest["adapterValidResponses"],
              "baseTechnical": totals["baseTechnical"], "adapterTechnical": totals["adapterTechnical"],
              "pendingPairs": totals["pending"], "semanticReview": "required", "deployable": False}
    return result, [(r["id"], r["baseVerdict"], r["baseSummary"]) for r in rows]


def run(args):
    base = Path(args.model).resolve(strict=True)
    source = Path(args.sweep).resolve(strict=True)
    output = Path(args.output).resolve()
    if (not source.is_dir() or source == base or base in source.parents or source in base.parents or
            output.exists() or not output.parent.is_dir() or output in (base, source) or
            base in output.parents or source in output.parents):
        raise ValueError("Use separate model, completed sweep and new output directories")
    frozen = checked_sweep(base, source)
    source_hash, plans, reports, metrics = frozen
    prompts = bridge("prompts")
    if len(prompts["cases"]) != 40:
        raise ValueError("Unexpected development suite")
    output.mkdir(exist_ok=False)
    results, reference = [], None
    for variant, report, training_metrics in zip(plans, reports, metrics):
        name = variant["id"]
        if verify_model_files(base, source / name)["trainingReport"] != report:
            raise ValueError("Training report changed")
        start = time.monotonic()
        process = subprocess.run([sys.executable, str(ROOT / "training" / "adapter_runtime.py"),
                                  "--model", str(base), "--adapter", str(source / name),
                                  "--output", str(output / name), "--device", args.device,
                                  "--suite", "development", "--synthetic-offline-confirmed"],
                                 cwd=ROOT, check=False, stdout=sys.stderr)
        pair, answers = checked_pair(output / name, report, prompts, args.device, process.returncode)
        if pair["identity"] != training_metrics["identity"]:
            raise ValueError("Runtime generation does not match sweep")
        if reference is None:
            reference = answers
        changed = sum(a != b for a, b in zip(reference, answers))
        results.append({"id": name, "options": variant["plan"]["options"],
                        "finalValidationLoss": training_metrics["finalValidationLoss"], **pair,
                        "baseDifferencesFromFirstPair": changed,
                        "elapsedSeconds": round(time.monotonic() - start, 3)})
        print("Completed development pair " + name, file=sys.stderr, flush=True)
    if checked_sweep(base, source) != frozen or bridge("prompts") != prompts:
        raise ValueError("Sweep or development suite changed during evaluation")
    # Publish the completion marker only after every pair validates, not merely after inference.
    result = {"schema": SCHEMA, "sourceManifestSha256": source_hash, "suite": prompts["suite"],
              "fingerprint": prompts["fingerprint"], "device": args.device, "complete": True,
              "syntheticOnly": True, "holdoutUsed": False, "deployable": False, "selection": None,
              "semanticQualityMeasured": False, "runs": results,
              "limitations": ["Four separate paired runs; base differences are reported, not hidden.",
                              "Valid response counts and validation loss are not semantic quality.",
                              "Manual review of each original bundle is still required.",
                              "No holdout tuning, automatic model selection or deployment."]}
    temporary = output / ".manifest.json.tmp"
    write_json(temporary, result)
    temporary.replace(output / "manifest.json")
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("model", "sweep", "output"):
        parser.add_argument("--" + key, required=True)
    parser.add_argument("--device", choices=["cpu", "cuda"], required=True)
    parser.add_argument("--synthetic-offline-confirmed", action="store_true", required=True)
    args = parser.parse_args(argv)
    try:
        print(json.dumps(run(args), ensure_ascii=False, allow_nan=False))
        return 0
    except (ValueError, OSError, RuntimeError, TypeError, KeyError, IndexError, ImportError, subprocess.SubprocessError) as exc:
        print("Sweep evaluation failed: " + type(exc).__name__ + ". No complete manifest published; inspect partial outputs.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
