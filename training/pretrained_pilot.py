"""Bounded mechanical LoRA pilot on a pinned public pretrained checkpoint.

Not a reviewed-corpus training run; never eligible for release.
Download the allowlisted model files separately, then run offline.
"""
import argparse
import contextlib
import json
import math
from pathlib import Path
try:
    import resource
except ImportError:
    resource = None
import sys
import time
from types import SimpleNamespace
from unittest.mock import patch

from finetune import fit_adapter, local_model_info, encode_example, parse_rows, sha, offline_environment, hash_regular_file
from adapter_runtime import load_runtime, generate_case, prompt_tokens

MODEL = "HuggingFaceTB/SmolLM2-135M-Instruct"
REVISION = "12fd25f77366fa6b3b4b768ec3050bf629380bac"
WEIGHTS_SHA256 = "5af571cbf074e6d21a03528d2330792e532ca608f24ac70a143f6b369968ab8c"
FILES = {"config.json", "generation_config.json", "merges.txt", "model.safetensors",
         "special_tokens_map.json", "tokenizer.json", "tokenizer_config.json", "vocab.json"}
SCHEMA = "financeos-pretrained-pilot-v1"


def fixture(question, answer):
    return {"messages": [{"role": "user", "content": question},
                         {"role": "assistant", "content": json.dumps({"summary": answer, "evidenceIds": ["pilot"]}, ensure_ascii=False)}]}


def corpus():
    # Fixed explicitly authored mechanics-only data, not the FinanceOS release corpus.
    rows = {"train": [
        fixture("Fiktivní podklad pilot: příjem 820 Kč, výdaj 310 Kč. Kolik zbývá?", "Zbývá 510 Kč."),
        fixture("Fiktivní podklad pilot: úspory 1230 Kč, cíl 2500 Kč. Kolik chybí?", "Chybí 1270 Kč."),
        fixture("Fiktivní podklad pilot: 3 kusy po 170 Kč. Celková hodnota?", "Celková hodnota je 510 Kč."),
        fixture("Fiktivní podklad pilot: dluh 960 Kč, splátka 240 Kč bez úroku. Zůstatek?", "Zůstává 720 Kč."),
        fixture("Fiktivní podklad pilot: nákup za 1100 Kč, hodnota 1320 Kč, bez poplatku. Rozdíl?", "Hodnota je vyšší o 220 Kč."),
        fixture("Fiktivní podklad pilot: počet kusů neznámý, cena kusu 84 Kč. Celková hodnota?", "Celkovou hodnotu nelze určit."),
        fixture("Fiktivní podklad pilot: vklad 700 Kč a výběr 150 Kč. Čistý tok?", "Čistý tok je 550 Kč."),
        fixture("Fiktivní podklad pilot: původní hodnota 200 Kč, současná 250 Kč. Změna v procentech?", "Hodnota vzrostla o 25 %.")
    ], "validation": [
        fixture("Fiktivní podklad pilot: příjem 930 Kč, výdaj 420 Kč. Rozdíl?", "Rozdíl je 510 Kč."),
        fixture("Fiktivní podklad pilot: cíl 3100 Kč, naspořeno 1670 Kč. Kolik chybí?", "Chybí 1430 Kč."),
        fixture("Fiktivní podklad pilot: cena je 123 Kč, počet kusů není doložen. Hodnota?", "Hodnotu nelze určit.")
    ]}
    manifest = {"schema": "financeos-pretrained-pilot-fixture-v1", "syntheticOnly": True}
    for split, examples in rows.items():
        raw = "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in examples).encode("utf-8")
        manifest[split] = {"count": len(examples), "sha256": sha(raw)}
        rows[split] = parse_rows(raw, manifest[split])
    return manifest, rows


def require_model(directory):
    base = Path(directory).resolve(strict=True)
    if {p.name for p in base.iterdir()} != FILES:
        raise ValueError("Expected exactly the pinned checkpoint file allowlist")
    if any(p.is_symlink() or not p.is_file() for p in base.iterdir()):
        raise ValueError("Expected regular checkpoint files")
    base, config, files = local_model_info(base)
    if config["model_type"] != "llama" or hash_regular_file(base / "model.safetensors") != WEIGHTS_SHA256:
        raise ValueError("Pinned pretrained checkpoint mismatch")
    return base, files


def run(model, output):
    base, before_files = require_model(model)
    out = Path(output).resolve()
    if out.exists() or not out.parent.is_dir() or out == base or base in out.parents or out in base.parents:
        raise ValueError("Expected new separate output")
    offline_environment()
    import torch
    import peft
    from transformers import AutoTokenizer
    from peft import get_peft_model_state_dict
    torch.set_num_threads(2)
    torch.manual_seed(42)
    manifest, rows = corpus()
    tokenizer = AutoTokenizer.from_pretrained(str(base), local_files_only=True, trust_remote_code=False)
    token_counts = {k: [len(encode_example(tokenizer, row, 512)[0]) for row in v] for k, v in rows.items()}
    captured = {}
    original_wrap = peft.get_peft_model

    def capture(*args, **kwargs):
        wrapped = original_wrap(*args, **kwargs)
        captured["initial"] = {k: t.detach().cpu().clone() for k, t in get_peft_model_state_dict(wrapped).items()}
        return wrapped

    start = time.monotonic()
    args = SimpleNamespace(model=base, output=out, device="cpu", method="lora", dtype="float32",
                           rank=8, epochs=2, learning_rate=0.0001, max_length=512, seed=42)
    with patch.object(peft, "get_peft_model", side_effect=capture), contextlib.redirect_stdout(sys.stderr):
        report = fit_adapter(args, manifest, None, rows, run_kind="synthetic-smoke")
    training_seconds = time.monotonic() - start
    if report["review"] is not None or report["runKind"] != "synthetic-smoke":
        raise ValueError("Pilot mislabeled as reviewed training")
    runtime, runtime_tokenizer = load_runtime(base, out, "cpu", 8)
    reloaded = get_peft_model_state_dict(runtime)
    if set(reloaded) != set(captured["initial"]):
        raise ValueError("Adapter tensor identity mismatch")
    changed = sum(not torch.equal(reloaded[k].detach().cpu(), v) for k, v in captured["initial"].items())
    if not changed:
        raise ValueError("No adapter tensors changed")
    observations = []
    for row in rows["validation"]:
        prompt = row["messages"][0]["content"]
        ids = prompt_tokens(runtime_tokenizer, prompt, 512, 64)
        tokens = torch.tensor([ids])
        with torch.inference_mode():
            active = runtime(input_ids=tokens).logits
            with runtime.disable_adapter():
                baseline = runtime(input_ids=tokens).logits
                base_answer = generate_case(runtime, runtime_tokenizer, ids, "cpu", 64)
            adapter_answer = generate_case(runtime, runtime_tokenizer, ids, "cpu", 64)
        difference = float((active - baseline).abs().max().item())
        if not math.isfinite(difference) or difference <= 0:
            raise ValueError("Adapter did not change logits")
        observations.append({"prompt": prompt, "expected": json.loads(row["messages"][1]["content"]),
                             "base": base_answer, "adapter": adapter_answer, "maxLogitDifference": difference})
    if require_model(base)[1] != before_files or report["adapterSha256"] != hash_regular_file(out / "adapter_model.safetensors"):
        raise ValueError("Model or adapter files changed")
    return {"schema": SCHEMA, "model": MODEL, "revision": REVISION, "weightsSha256": WEIGHTS_SHA256,
            "syntheticOnly": True, "randomTinyModel": False, "reviewedCorpus": False,
            "trainRows": len(rows["train"]), "validationRows": len(rows["validation"]),
            "tokenCounts": token_counts, "configuration": report["configuration"],
            "trainableParameters": report["trainableParameters"], "totalParameters": report["totalParameters"],
            "validationLossBefore": report["validationLossBefore"], "epochs": report["epochs"],
            "versions": report["versions"], "changedAdapterTensors": changed,
            "baseFilesUnchanged": True, "adapterReloaded": True, "trainingSeconds": round(training_seconds, 3),
            "peakProcessRssKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if resource is not None and sys.platform.startswith("linux") else None,
            "observations": observations, "semanticQualityMeasured": False, "holdoutUsed": False,
            "deployable": False, "limitations": ["Mechanical pilot on an English-oriented small pretrained model.",
              "Loss and changed logits do not prove financial answer correctness.",
              "Separate toy examples, not the 156-example reviewed corpus or holdout.",
              "Process peak RSS includes inference; not a general hardware requirement."]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--pilot-confirmed", action="store_true", required=True)
    args = parser.parse_args()
    print(json.dumps(run(args.model, args.output), ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
