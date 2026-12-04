"""Read-only comparison of four manually reviewed development sweep variants."""
import argparse
import json
import math
from pathlib import Path
import sys
import subprocess

from evaluate_sweep import SCHEMA as EVALUATION_SCHEMA, bounded_json, checked_sweep, checked_pair
from adapter_runtime import bridge

SCHEMA = "financeos-lora-sweep-selection-v1"
POLICY = {"minimumPassRatePct": 90, "maximumCritical": 0, "maximumTechnical": 0,
          "maximumRegressions": 0, "minimumImprovements": 1}


def screen(metrics, complete):
    p = POLICY
    checks = {"complete-review": complete,
              "pass-rate": metrics["adapterPassRatePct"] is not None and metrics["adapterPassRatePct"] >= p["minimumPassRatePct"],
              "critical": metrics["adapterCritical"] <= p["maximumCritical"],
              "technical": metrics["adapterTechnical"] <= p["maximumTechnical"],
              "regressions": complete and metrics["regressed"] <= p["maximumRegressions"],
              "improvements": complete and metrics["improved"] >= p["minimumImprovements"]}
    return [key for key, passed in checks.items() if not passed]


def recommendations(rows, reference_consistent):
    blockers = []
    if not all(row["complete"] for row in rows):
        blockers.append("incomplete-review")
    if not reference_consistent:
        blockers.append("base-reference-inconsistent")
    eligible = [row for row in rows if not row["blockers"]]
    if not eligible:
        blockers.append("no-eligible-variant")
    if blockers:
        return {"blockers": blockers, "rankedCandidates": [], "recommendedCandidates": []}
    # Semantic pass count first; then parameter and epoch cost. Loss remains
    # diagnostic, never a tiebreaker for answer quality. Preserve exact ties.
    def key(row):
        return (-row["metrics"]["adapterPassRatePct"], row["trainableParameters"], row["options"]["epochs"])
    ranked = sorted(eligible, key=key)
    return {"blockers": [], "rankedCandidates": [r["id"] for r in ranked],
            "recommendedCandidates": [r["id"] for r in ranked if key(r) == key(ranked[0])]}


def checked_review(directory, original_dir, training_report, original_pair):
    manifest, _ = bounded_json(original_dir / "manifest.json", 64 * 1024)
    base, _ = bounded_json(directory / "base-bundle.json", 512 * 1024)
    adapter, _ = bounded_json(directory / "adapter-bundle.json", 512 * 1024)
    compared = bridge("compare-development", {"trainingReport": training_report, "manifest": manifest,
                                               "base": base, "adapter": adapter})
    for key in ("identity", "manifestHash", "baseReportHash", "adapterReportHash"):
        if compared[key] != original_pair[key]:
            raise ValueError("Reviewed bundles differ from original generation")
    if compared["total"]["cases"] != 40 or len(compared["rows"]) != 40:
        raise ValueError("Invalid reviewed comparison")
    return compared


def run(args):
    model = Path(args.model).resolve(strict=True)
    sweep = Path(args.sweep).resolve(strict=True)
    evaluation = Path(args.evaluation).resolve(strict=True)
    reviewed = Path(args.reviewed).resolve(strict=True)
    directories = (model, sweep, evaluation, reviewed)
    if any(not p.is_dir() for p in directories) or any(
            a == b or a in b.parents or b in a.parents
            for i, a in enumerate(directories) for b in directories[i+1:]):
        raise ValueError("Use four separate model, sweep, evaluation and reviewed directories")
    frozen = checked_sweep(model, sweep)
    source_hash, plans, reports, training_metrics = frozen
    manifest, evaluation_hash = bounded_json(evaluation / "manifest.json", 2 * 1024 * 1024)
    prompts = bridge("prompts")
    if (manifest["schema"] != EVALUATION_SCHEMA or manifest["sourceManifestSha256"] != source_hash or
            manifest["suite"] != prompts["suite"] or manifest["fingerprint"] != prompts["fingerprint"] or
            manifest["complete"] is not True or manifest["syntheticOnly"] is not True or
            manifest["holdoutUsed"] is not False or manifest["deployable"] is not False or
            manifest["selection"] is not None or manifest["semanticQualityMeasured"] is not False or
            manifest["device"] not in ("cpu", "cuda") or len(manifest["runs"]) != len(plans)):
        raise ValueError("Incompatible original evaluation manifest")
    rows, reference, reviewed_reference = [], None, None
    references_consistent = True
    for variant, report, training, declared in zip(plans, reports, training_metrics, manifest["runs"]):
        name = variant["id"]
        original_dir, reviewed_dir = evaluation / name, reviewed / name
        for directory in (original_dir, reviewed_dir):
            if directory.is_symlink() or directory.resolve(strict=True).parent != directory.parent:
                raise ValueError("Expected fixed variant directory")
        # Original run status is derived from the recorded technical counts;
        # checked_pair independently recomputes them from canonical artifacts.
        code = 0 if declared["baseTechnical"] == declared["adapterTechnical"] == 0 else 1
        pair, answers = checked_pair(original_dir, report, prompts, manifest["device"], code)
        if reference is None:
            reference = answers
        differences = sum(a != b for a, b in zip(reference, answers))
        elapsed = declared["elapsedSeconds"]
        if type(elapsed) not in (int, float) or not math.isfinite(elapsed) or elapsed < 0:
            raise ValueError("Invalid evaluation duration")
        expected = {"id": name, "options": variant["plan"]["options"],
                    "finalValidationLoss": training["finalValidationLoss"], **pair,
                    "baseDifferencesFromFirstPair": differences, "elapsedSeconds": elapsed}
        if expected != declared or pair["identity"] != training["identity"]:
            raise ValueError("Original evaluation metrics mismatch")
        result = checked_review(reviewed_dir, original_dir, report, pair)
        base_review = [(r["id"], r["baseSummary"], r["baseVerdict"]) for r in result["rows"]]
        if reviewed_reference is None:
            reviewed_reference = base_review
        review_differences = sum(a != b for a, b in zip(reviewed_reference, base_review))
        references_consistent = references_consistent and differences == 0 and review_differences == 0
        complete, metrics = result["complete"], result["total"]
        rows.append({"id": name, "options": variant["plan"]["options"], "identity": result["identity"],
                     "baseReportHash": result["baseReportHash"], "adapterReportHash": result["adapterReportHash"],
                     "baseReviewHash": result["baseReviewHash"], "adapterReviewHash": result["adapterReviewHash"],
                     "complete": complete, "metrics": metrics, "topics": result["topics"],
                     "finalValidationLoss": training["finalValidationLoss"],
                     "trainableParameters": training["trainableParameters"],
                     "baseDifferencesFromFirstPair": differences, "baseReviewDifferencesFromFirstPair": review_differences,
                     "blockers": screen(metrics, complete)})
    if checked_sweep(model, sweep) != frozen or bounded_json(evaluation / "manifest.json", 2 * 1024 * 1024)[1] != evaluation_hash or bridge("prompts") != prompts:
        raise ValueError("Source evidence changed during comparison")
    decision = recommendations(rows, references_consistent)
    return {"schema": SCHEMA, "sourceManifestSha256": source_hash, "evaluationManifestSha256": evaluation_hash,
            "suite": prompts["suite"], "fingerprint": prompts["fingerprint"], "policy": POLICY,
            "baseReferencesConsistent": references_consistent, "runs": rows, **decision,
            "holdoutUsed": False, "deployable": False, "selection": None,
            "limitations": ["Recommendation for further evaluation only; no automatic selection or activation.",
                            "Single seed and authored development questions, no independent generalization.",
                            "Manual judgments and imported evidence are not authenticated.",
                            "Ties in pass rate, trainable parameters and epochs remain ties; loss is diagnostic only.",
                            "Do not use the holdout for model selection."]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("model", "sweep", "evaluation", "reviewed"):
        parser.add_argument("--" + key, required=True)
    args = parser.parse_args(argv)
    try:
        print(json.dumps(run(args), ensure_ascii=False, allow_nan=False, indent=2))
        return 0
    except (ValueError, OSError, RuntimeError, TypeError, KeyError, IndexError, ImportError, subprocess.SubprocessError) as exc:
        print("Sweep comparison rejected: " + type(exc).__name__ + ". Check original and reviewed evidence.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
