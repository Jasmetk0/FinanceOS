"""Explicit local LoRA paired synthetic benchmark; no server or arbitrary prompts."""
import argparse
import contextlib
import json
from pathlib import Path
import subprocess
import sys
import time

from finetune import ROOT, offline_environment
from verify_model_files import verify_model_files

MAX_NEW_TOKENS = 512
SUITES = {"development": ("prompts", "bundles", 40), "holdout": ("holdout-prompts", "holdout-bundles", 10)}


def suite_actions(suite):
    if suite not in SUITES:
        raise ValueError("Invalid fixed synthetic suite")
    return SUITES[suite]


def bridge(action, payload=None):
    raw = None if payload is None else json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
    if raw is not None and len(raw) > 8 * 1024 * 1024:
        raise ValueError("Bridge input too large")
    result = subprocess.run(["node", str(ROOT / "scripts" / "adapter-runtime.mjs"), action],
                            cwd=ROOT, input=raw if raw is not None else b"", stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, check=True, timeout=120)
    if len(result.stdout) > 8 * 1024 * 1024:
        raise ValueError("Bridge output too large")
    return json.loads(result.stdout.decode("utf-8"))


def validate_adapter_config(config, rank):
    if (not isinstance(config, dict) or config.get("peft_type") != "LORA" or
            config.get("task_type") != "CAUSAL_LM" or type(config.get("r")) is not int or
            config["r"] != rank or config.get("lora_alpha") != 2 * rank or config.get("lora_dropout") != 0 or
            config.get("bias") != "none" or sorted(config.get("target_modules") or []) != ["q_proj", "v_proj"] or
            any(config.get(k) for k in ("auto_mapping", "modules_to_save", "rank_pattern", "alpha_pattern",
                                       "use_dora", "use_rslora", "use_qalora", "layer_replication", "trainable_token_indices",
                                       "loftq_config", "megatron_config", "target_parameters"))):
        raise ValueError("Unsupported adapter configuration")


def prompt_tokens(tokenizer, prompt, limit, max_new_tokens=MAX_NEW_TOKENS):
    ids = tokenizer.apply_chat_template([{"role": "user", "content": prompt}], tokenize=True,
                                        add_generation_prompt=True, return_dict=False)
    if not isinstance(ids, list) or not ids or not all(type(t) is int and t >= 0 for t in ids) or len(ids) + max_new_tokens > limit:
        raise ValueError("Unsupported prompt template or context overflow")
    return ids


def generate_case(model, tokenizer, ids, device, max_new_tokens=MAX_NEW_TOKENS):
    import torch
    from transformers import GenerationConfig
    eos = tokenizer.eos_token_id
    if type(eos) is not int or eos < 0:
        raise ValueError("Tokenizer EOS required")
    inputs = torch.tensor([ids], device=device)
    config = GenerationConfig(do_sample=False, num_beams=1, max_new_tokens=max_new_tokens,
                              eos_token_id=eos, pad_token_id=eos, use_cache=True)
    if device == "cuda":
        torch.cuda.synchronize()
    start = time.perf_counter()
    with torch.inference_mode():
        output = model.generate(input_ids=inputs, attention_mask=torch.ones_like(inputs), generation_config=config)
    if device == "cuda":
        torch.cuda.synchronize()
    elapsed = round((time.perf_counter() - start) * 1000)
    tokens = output[0, len(ids):].tolist()
    stopped = bool(tokens and tokens[-1] == eos)
    content = tokenizer.decode(tokens[:-1] if stopped else tokens, skip_special_tokens=True,
                               clean_up_tokenization_spaces=False)
    if len(content) > 65536:
        raise ValueError("Generated output exceeds limit")
    return {"latencyMs": elapsed, "stopped": stopped, "content": content}


def load_runtime(base, adapter, device, rank):
    offline_environment()
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    from peft import PeftModel
    if device not in ("cpu", "cuda") or (device == "cuda" and not torch.cuda.is_available()):
        raise ValueError("Selected device unavailable")
    config_path = adapter / "adapter_config.json"
    with config_path.open("rb") as stream:
        raw = stream.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024:
        raise ValueError("Adapter config too large")
    validate_adapter_config(json.loads(raw.decode("utf-8")), rank)
    # Safetensors only; never let a missing adapter file fall back to pickle.
    if not (adapter / "adapter_model.safetensors").is_file() or (adapter / "adapter_model.bin").exists():
        raise ValueError("Expected safetensors-only adapter")
    tokenizer = AutoTokenizer.from_pretrained(str(base), local_files_only=True, trust_remote_code=False)
    model = AutoModelForCausalLM.from_pretrained(str(base), local_files_only=True,
                                                 trust_remote_code=False, use_safetensors=True,
                                                 dtype=torch.float32).to(device)
    model = PeftModel.from_pretrained(model, str(adapter), local_files_only=True, is_trainable=False).eval()
    if any(p.requires_grad for p in model.parameters()):
        raise ValueError("Unexpected trainable parameters in runtime")
    return model, tokenizer


def run(args):
    base, adapter = Path(args.model).resolve(strict=True), Path(args.adapter).resolve(strict=True)
    out = Path(args.output).resolve()
    if out.exists() or not out.parent.is_dir() or out in (base, adapter) or base in out.parents or adapter in out.parents:
        raise ValueError("Output must be a new separate directory")
    before = verify_model_files(base, adapter)
    if before["configMatch"] != "matched":
        raise ValueError("Legacy unbound adapter config is not supported")
    identity = bridge("check-training", before["trainingReport"])
    prompt_action, bundle_action, expected_count = suite_actions(getattr(args, "suite", "development"))
    manifest = bridge(prompt_action)
    cases = manifest["cases"]
    if len(cases) != expected_count:
        raise ValueError("Unexpected synthetic suite size")
    model, tokenizer = load_runtime(base, adapter, args.device, identity["rank"])
    limit = min(identity["contextLimit"], model.config.max_position_embeddings)
    encoded = [prompt_tokens(tokenizer, c["prompt"], limit) for c in cases]
    rows = {"fingerprint": manifest["fingerprint"], "base": [], "adapter": []}
    for i, (case, ids) in enumerate(zip(cases, encoded)):
        # Alternate within each pair, no parallel inference or retries.
        for mode in (("base", "adapter") if i % 2 == 0 else ("adapter", "base")):
            with model.disable_adapter() if mode == "base" else contextlib.nullcontext():
                result = generate_case(model, tokenizer, ids, args.device)
            rows[mode].append({"id": case["id"], **result})
        print("Completed paired synthetic case %d/%d" % (i + 1, len(cases)), file=sys.stderr, flush=True)
    if verify_model_files(base, adapter) != before:
        raise ValueError("Model files changed during evaluation")
    bundled = bridge(bundle_action, rows)
    # No raw failed generation text retained. Development bundles can be
    # imported into Evaluation Studio; holdout bundles are deliberately separate.
    manifest = {"schema": bundled["schema"], "syntheticOnly": True, "identity": identity,
                "suite": manifest["suite"], "fingerprint": rows["fingerprint"],
                "runtime": {"engine": "transformers-peft", "device": args.device, "dtype": "float32",
                            "maxNewTokens": MAX_NEW_TOKENS, "decoding": "greedy-unconstrained"},
                "baseReportHash": bundled["base"]["summary"]["reportHash"],
                "adapterReportHash": bundled["adapter"]["summary"]["reportHash"],
                "baseValidResponses": bundled["base"]["summary"]["validResponses"],
                "adapterValidResponses": bundled["adapter"]["summary"]["validResponses"],
                "caseCount": len(cases), "semanticReview": "required", "deployable": False,
                "limitations": [("Single paired authored holdout run, not blinded external evaluation." if prompt_action == "holdout-prompts" else "Single paired development-suite run, not independent generalization."),
                                "No Ollama constrained decoding or runtime digest. Do not compare latency directly.",
                                "Byte checks do not prove provenance, model format safety or hostile mutation resistance.",
                                "No live finance access, automatic promotion or training."]}
    out.mkdir(exist_ok=False)
    for mode in ("base", "adapter"):
        with (out / (mode + "-bundle.json")).open("x", encoding="utf-8") as stream:
            json.dump(bundled[mode]["bundle"], stream, ensure_ascii=False, allow_nan=False)
    with (out / ".manifest.json.tmp").open("x", encoding="utf-8") as stream:
        json.dump(manifest, stream, ensure_ascii=False, allow_nan=False)
    (out / ".manifest.json.tmp").replace(out / "manifest.json")
    return manifest


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("model", "adapter", "output"):
        parser.add_argument("--" + key, required=True)
    parser.add_argument("--device", required=True, choices=["cpu", "cuda"])
    parser.add_argument("--suite", choices=list(SUITES), default="development")
    parser.add_argument("--synthetic-offline-confirmed", action="store_true", required=True)
    args = parser.parse_args(argv)
    try:
        result = run(args)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
        return 0 if result["baseValidResponses"] == result["adapterValidResponses"] == result["caseCount"] else 1
    except (ValueError, OSError, RuntimeError, TypeError, KeyError, ImportError, subprocess.SubprocessError) as exc:
        print("Paired runtime failed: " + type(exc).__name__ + ". Check local prerequisites and context.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
