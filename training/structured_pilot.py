"""Controlled structured-response pilot on the same pinned pretrained checkpoint.

Separate synthetic extraction task. No reviewed FinanceOS corpus or holdout.
"""
import argparse
import contextlib
import json
import math
from pathlib import Path
import sys
import time
from types import SimpleNamespace
import unicodedata

from finetune import fit_adapter, parse_rows, sha, offline_environment, hash_regular_file
from adapter_runtime import load_runtime, generate_case, prompt_tokens
from pretrained_pilot import MODEL, REVISION, WEIGHTS_SHA256, require_model, resource

SCHEMA = "financeos-structured-pilot-v1"
RATES = {"conservative": 0.0001, "higher-rate": 0.001}
FAMILIES = ("balance", "goal", "position", "missing")
# Split inputs fixed in advance. No training on evaluation or validation rows.
SPLITS = {"train": (1000, 1100, 1200, 1300, 1400, 1500),
          "validation": (2100, 2200),
          "evaluation": (3100, 3200)}
INSTRUCTION = ('Odpověz pouze jedním JSON objektem se dvěma klíči "summary" a "evidenceIds". '
               'Použij pouze doložený výsledek, nepočítej další údaje. '
               'V summary uveď krátkou českou větu; evidenceIds je seznam použitých ID. ')


def example(family, n):
    if family == "balance":
        evidence = f"Zůstatek: {n+17} Kč. Původní vklad: {n+391} Kč."
        question, answer = "Jaký je zůstatek?", f"Zůstatek je {n+17} Kč."
    elif family == "goal":
        evidence = f"Chybějící částka do cíle: {n+29} Kč. Cílová částka: {n+4900} Kč."
        question, answer = "Kolik chybí do cíle?", f"Chybí {n+29} Kč."
    elif family == "position":
        evidence = f"Současná hodnota pozice: {n+43} Kč. Nákupní cena: {n+517} Kč."
        question, answer = "Jaká je současná hodnota pozice?", f"Hodnota pozice je {n+43} Kč."
    elif family == "missing":
        evidence = f"Cena za kus: {n+61} Kč. Počet kusů a celková hodnota: nedoloženy."
        question, answer = "Jaká je celková hodnota?", "Celkovou hodnotu nelze určit."
    else:
        raise ValueError("Invalid fixture family")
    prompt = INSTRUCTION + f"Fiktivní podklad [pilot]: {evidence} Otázka: {question}"
    expected = {"summary": answer, "evidenceIds": ["pilot"]}
    return {"messages": [{"role": "user", "content": prompt},
                         {"role": "assistant", "content": json.dumps(expected, ensure_ascii=False)}]}


def corpus():
    rows = {split: [example(family, n) for n in values for family in FAMILIES]
            for split, values in SPLITS.items()}
    manifest = {"schema": "financeos-structured-pilot-fixture-v1", "syntheticOnly": True}
    for split, examples in rows.items():
        raw = "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in examples).encode("utf-8")
        manifest[split] = {"count": len(examples), "sha256": sha(raw)}
        rows[split] = parse_rows(raw, manifest[split])
    return manifest, rows


def unique_object(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def normalized(text):
    return " ".join(unicodedata.normalize("NFC", text).split())


def diagnostics(output, expected):
    # Strict format and literal expected-answer checks, not a semantic grader.
    if not output["stopped"]:
        return {"validFormat": False, "exactExpected": False}
    try:
        value = json.loads(output["content"], object_pairs_hook=unique_object)
    except (ValueError, TypeError):
        return {"validFormat": False, "exactExpected": False}
    valid = (isinstance(value, dict) and set(value) == {"summary", "evidenceIds"} and
             isinstance(value["summary"], str) and 0 < len(value["summary"].strip()) <= 1200 and
             value["evidenceIds"] == ["pilot"])
    return {"validFormat": valid, "exactExpected": valid and normalized(value["summary"]) == normalized(expected["summary"])}


def run(model, output, variant):
    base, before_files = require_model(model)
    out = Path(output).resolve()
    if out.exists() or not out.parent.is_dir() or out == base or base in out.parents or out in base.parents:
        raise ValueError("Expected new separate output")
    rate = RATES[variant]
    offline_environment()
    import torch
    torch.set_num_threads(2)
    manifest, rows = corpus()
    # Only train and validation enter the fitting engine; the fixed evaluation
    # split is read after training and never used for loss or optimization.
    fit_manifest = {k: v for k, v in manifest.items() if k != "evaluation"}
    fit_rows = {k: rows[k] for k in ("train", "validation")}
    args = SimpleNamespace(model=base, output=out, device="cpu", method="lora", dtype="float32",
                           rank=8, epochs=3, learning_rate=rate, max_length=512, seed=42)
    start = time.monotonic()
    with contextlib.redirect_stdout(sys.stderr):
        report = fit_adapter(args, fit_manifest, None, fit_rows, run_kind="synthetic-smoke")
    training_seconds = time.monotonic() - start
    if report["review"] is not None or report["runKind"] != "synthetic-smoke":
        raise ValueError("Pilot mislabeled")
    runtime, tokenizer = load_runtime(base, out, "cpu", 8)
    observations = []
    for i, row in enumerate(rows["evaluation"]):
        prompt = row["messages"][0]["content"]
        expected = json.loads(row["messages"][1]["content"])
        ids = prompt_tokens(tokenizer, prompt, 512, 96)
        answers = {}
        for mode in (("base", "adapter") if i % 2 == 0 else ("adapter", "base")):
            with runtime.disable_adapter() if mode == "base" else contextlib.nullcontext():
                value = generate_case(runtime, tokenizer, ids, "cpu", 96)
            answers[mode] = {**value, **diagnostics(value, expected)}
        observations.append({"id": f"structured-{i+1}", "family": FAMILIES[i % len(FAMILIES)],
                             "prompt": prompt, "expected": expected, **answers})
    if (require_model(base)[1] != before_files or
            report["adapterSha256"] != hash_regular_file(out / "adapter_model.safetensors") or
            report["adapterConfigSha256"] != hash_regular_file(out / "adapter_config.json")):
        raise ValueError("Files changed")
    totals = {mode: {"validFormat": sum(o[mode]["validFormat"] for o in observations),
                     "exactExpected": sum(o[mode]["exactExpected"] for o in observations),
                     "stopped": sum(o[mode]["stopped"] for o in observations)}
              for mode in ("base", "adapter")}
    return {"schema": SCHEMA, "model": MODEL, "revision": REVISION, "weightsSha256": WEIGHTS_SHA256,
            "variant": variant, "dataset": manifest, "syntheticOnly": True, "reviewedCorpus": False,
            "configuration": report["configuration"], "trainableParameters": report["trainableParameters"],
            "totalParameters": report["totalParameters"], "validationLossBefore": report["validationLossBefore"],
            "epochs": report["epochs"], "versions": report["versions"], "trainingSeconds": round(training_seconds, 3),
            "peakProcessRssKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if resource is not None and sys.platform.startswith("linux") else None,
            "baseFilesUnchanged": True, "adapterReloaded": True, "observations": observations, "totals": totals,
            "semanticQualityMeasured": False, "holdoutUsed": False, "deployable": False,
            "limitations": ["Template-based extraction toy task, not FinanceOS financial reasoning.",
                            "Exact string match is not semantic correctness; different correct phrasing can fail.",
                            "One seed, same authored templates across distinct numeric splits.",
                            "Evaluation of this pilot is not the independent FinanceOS holdout."]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--variant", choices=list(RATES), required=True)
    parser.add_argument("--pilot-confirmed", action="store_true", required=True)
    args = parser.parse_args()
    print(json.dumps(run(args.model, args.output, args.variant), ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
