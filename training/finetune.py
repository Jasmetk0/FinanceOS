"""Experimental offline LoRA SFT; no model downloads or automatic deployment."""
import argparse
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import random
import re
import stat
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = "financeos-lora-run-v1"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def node(script, *args):
    return subprocess.run(
        ["node", str(ROOT / "scripts" / script), *map(str, args)],
        cwd=ROOT, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        timeout=120,
    ).stdout


def load_reviewed_corpus(review):
    """Use the existing exact-corpus review gate, never arbitrary training files."""
    review = Path(review).resolve(strict=True)
    if not review.is_file() or review.stat().st_size > 256 * 1024:
        raise ValueError("Invalid review file")
    # Read and validate once in Node, so a replaced review file cannot supply
    # different approvals to the summary and to the two split exports.
    snapshot = json.loads(node("review-ai-training-data.mjs", "snapshot", review, "--review-confirmed"))
    if snapshot.get("schema") != "financeos-reviewed-training-snapshot-v1":
        raise ValueError("Invalid reviewed snapshot")
    manifest, summary = snapshot["manifest"], snapshot["review"]
    if summary.get("allExamplesMarkedPass") is not True or not re.fullmatch(r"[a-f0-9]{64}", summary.get("reviewHash", "")):
        raise ValueError("Review incomplete or unbound")
    rows = {}
    for split in ("train", "validation"):
        rows[split] = parse_rows(snapshot[split].encode("utf-8"), manifest[split])
    return manifest, summary, rows


def parse_rows(data, expected):
    if len(data) > 4 * 1024 * 1024 or sha(data) != expected["sha256"]:
        raise ValueError("Corpus hash or size mismatch")
    rows = [json.loads(line) for line in data.decode("utf-8").splitlines()]
    if not rows or len(rows) != expected["count"]:
        raise ValueError("Corpus count mismatch")
    for row in rows:
        if set(row) != {"messages"} or len(row["messages"]) != 2:
            raise ValueError("Expected two-message chat")
        for message, role in zip(row["messages"], ("user", "assistant")):
            if set(message) != {"role", "content"} or message["role"] != role or not isinstance(message["content"], str) or not message["content"].strip():
                raise ValueError("Invalid chat message")
        answer = json.loads(row["messages"][1]["content"])
        if set(answer) != {"summary", "evidenceIds"} or not isinstance(answer["summary"], str) or not 1 <= len(answer["summary"]) <= 1200:
            raise ValueError("Invalid structured answer")
        ids = answer["evidenceIds"]
        if not isinstance(ids, list) or not ids or not all(isinstance(x, str) and x for x in ids) or len(set(ids)) != len(ids):
            raise ValueError("Invalid evidence identifiers")
    return rows


def encode_example(tokenizer, row, limit):
    """No truncation; require exact token prefix before masking user text.
    Unsupported templates fail closed rather than train on a guessed boundary.
    """
    messages = row["messages"]
    prefix = tokenizer.apply_chat_template(messages[:1], tokenize=True, add_generation_prompt=True, return_dict=False)
    full = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=False, return_dict=False)
    if not isinstance(prefix, list) or not isinstance(full, list) or not prefix or not all(type(t) is int and t >= 0 for t in prefix + full):
        raise ValueError("Unsupported chat template output")
    if len(full) > limit or len(full) <= len(prefix) or full[:len(prefix)] != prefix:
        raise ValueError("Template prefix mismatch, empty answer or context overflow")
    return full, [-100] * len(prefix) + full[len(prefix):]


def hash_regular_file(path):
    """Stream a trusted local regular file, reject observed concurrent changes."""
    path = Path(path)
    def identity(s):
        return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
    before = path.stat()
    if not stat.S_ISREG(before.st_mode):
        raise ValueError("Expected regular file")
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        if identity(os.fstat(stream.fileno())) != identity(before):
            raise ValueError("File changed before hashing")
        remaining = before.st_size
        while remaining:
            chunk = stream.read(min(1024 * 1024, remaining))
            if not chunk:
                raise ValueError("File shortened during hashing")
            digest.update(chunk)
            remaining -= len(chunk)
        if stream.read(1) or identity(os.fstat(stream.fileno())) != identity(before):
            raise ValueError("File changed during hashing")
    if identity(path.stat()) != identity(before):
        raise ValueError("File changed after hashing")
    return digest.hexdigest()


def local_model_info(directory):
    base = Path(directory).resolve(strict=True)
    if not base.is_dir() or (base / "adapter_config.json").exists():
        raise ValueError("Expected a complete local base model, not an adapter")
    config_path = base / "config.json"
    if not config_path.is_file() or config_path.stat().st_size > 1024 * 1024:
        raise ValueError("Missing or oversized local configuration")
    config = json.loads(config_path.read_text(encoding="utf-8"))
    if config.get("model_type") not in {"llama", "qwen2"} or config.get("quantization_config") or config.get("auto_map"):
        raise ValueError("Only unquantized local Llama/Qwen2 without remote code supported")
    weights = sorted(base.glob("*.safetensors"))
    if not weights:
        raise ValueError("Local safetensors weights required")
    # Hash actual local model/tokenizer input files, not a mutable model name.
    files = sorted(p for p in base.iterdir() if p.is_file() and p.suffix in {".json", ".safetensors", ".model", ".txt", ".jinja", ".tiktoken"})
    if len(files) > 128:
        raise ValueError("Unexpected model file count")
    entries = []
    for path in files:
        entries.append({"name": path.name, "sha256": hash_regular_file(path)})
    return base, config, entries


def validated_options(args):
    if not 1 <= args.epochs <= 3 or not 1 <= args.rank <= 32 or not 256 <= args.max_length <= 8192 or not 0 <= args.seed < 2**32 or not math.isfinite(args.learning_rate) or not 1e-6 <= args.learning_rate <= 1e-3:
        raise ValueError("Training options outside supported bounds")
    method = getattr(args, "method", "lora")
    if method not in ("lora", "qlora") or (method == "qlora" and args.device != "cuda"):
        raise ValueError("QLoRA requires one supported CUDA device")
    if args.dtype == "bfloat16" and args.device != "cuda":
        raise ValueError("bfloat16 requires supported CUDA device in v1")


def offline_environment():
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", DO_NOT_TRACK="1")


def device_info(torch, args):
    method = getattr(args, "method", "lora")
    info = {"device": args.device, "method": method, "dtype": args.dtype, "torch": torch.__version__}
    if args.device == "cuda":
        if not torch.cuda.is_available():
            raise ValueError("CUDA unavailable")
        index = torch.cuda.current_device()
        capability = torch.cuda.get_device_capability(index)
        free, total = torch.cuda.mem_get_info(index)
        info.update(index=index, capability=list(capability), freeBytes=free, totalBytes=total, cudaVersion=torch.version.cuda)
        if args.dtype == "bfloat16" and not torch.cuda.is_bf16_supported():
            raise ValueError("CUDA bfloat16 unavailable")
        if method == "qlora":
            if capability < (6, 0) or not torch.version.cuda:
                raise ValueError("QLoRA requires NVIDIA CUDA capability >= 6.0")
            # Metadata presence does not prove that the GPU kernels work.
            info["bitsandbytes"] = importlib.metadata.version("bitsandbytes")
    return info


def preflight(args):
    """Inspect only the current synthetic corpus and local tokenizer; no weights loaded."""
    validated_options(args)
    offline_environment()
    import torch
    from transformers import AutoTokenizer
    hardware = device_info(torch, args)
    base, config, files = local_model_info(args.model)
    manifest = json.loads(node("export-ai-training-data.mjs", "manifest", "--synthetic-only"))
    tokenizer = AutoTokenizer.from_pretrained(str(base), local_files_only=True, trust_remote_code=False)
    context = config.get("max_position_embeddings")
    if type(context) is not int or context < 2:
        raise ValueError("Missing model context limit")
    limit = min(args.max_length, context)
    splits = {}
    for split in ("train", "validation"):
        rows = parse_rows(node("export-ai-training-data.mjs", split, "--synthetic-only"), manifest[split])
        encoded = [encode_example(tokenizer, row, limit) for row in rows]
        lengths = [len(ids) for ids, _ in encoded]
        answer_lengths = [sum(x != -100 for x in labels[1:]) for _, labels in encoded]
        splits[split] = {"count": len(rows), "minTokens": min(lengths), "maxTokens": max(lengths), "totalTokens": sum(lengths), "answerTokens": sum(answer_lengths)}
    review = json.loads(node("review-ai-training-data.mjs", "check", Path(args.review).resolve(strict=True))) if args.review else None
    return {"schema": "financeos-training-preflight-v1", "dataset": manifest, "review": review,
            "readyByReview": bool(review and review.get("allExamplesMarkedPass") is True),
            "hardware": hardware, "modelType": config["model_type"], "baseFiles": files,
            "baseWeightFileBytes": sum(p.stat().st_size for p in base.glob("*.safetensors")),
            "contextLimit": limit, "splits": splits, "weightsLoaded": False, "weightsModified": False,
            "limitations": ["Tokenizer prefix and context checks only; GPU kernels and memory fit are not tested.", "Disk weight size is not training memory.", "No automatic model selection or training approval."]}


def train(args):
    validated_options(args)
    # Explicit human-marked review required, revalidated by current Node code.
    manifest, review, rows = load_reviewed_corpus(args.review)
    return fit_adapter(args, manifest, review, rows, run_kind="reviewed-corpus")


def fit_adapter(args, manifest, review, rows, *, run_kind):
    """Internal engine; production CLI always requires the reviewed corpus."""
    validated_options(args)
    if run_kind not in {"reviewed-corpus", "synthetic-smoke"}:
        raise ValueError("Invalid run kind")
    base, config, base_files = local_model_info(args.model)
    out = Path(args.output).resolve()
    if out.exists() or out == base or base in out.parents or not out.parent.is_dir():
        raise ValueError("Output must be a new directory outside the base model")
    # Library offline flags are not an OS sandbox.
    offline_environment()
    import torch
    import transformers
    import peft
    from transformers import AutoModelForCausalLM, AutoTokenizer
    from peft import LoraConfig, TaskType, get_peft_model

    hardware = device_info(torch, args)
    method = hardware["method"]
    torch.manual_seed(args.seed)
    rng = random.Random(args.seed)
    tokenizer = AutoTokenizer.from_pretrained(str(base), local_files_only=True, trust_remote_code=False)
    context = config.get("max_position_embeddings")
    if type(context) is not int or context < 2:
        raise ValueError("Missing model context limit")
    limit = min(args.max_length, context)
    encoded = {split: [encode_example(tokenizer, row, limit) for row in split_rows] for split, split_rows in rows.items()}
    dtype = torch.float32 if args.dtype == "float32" else torch.bfloat16
    load_options = {"local_files_only": True, "trust_remote_code": False, "use_safetensors": True, "dtype": dtype}
    if method == "qlora":
        from transformers import BitsAndBytesConfig
        from peft import prepare_model_for_kbit_training
        load_options.update(quantization_config=BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                            bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=dtype),
                            device_map={"": hardware["index"]})
        model = AutoModelForCausalLM.from_pretrained(str(base), **load_options)
        if not getattr(model, "is_loaded_in_4bit", False):
            raise ValueError("Expected 4-bit quantized model")
        # No device_map=auto, CPU/disk offload or .to() on quantized model.
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True,
                                               gradient_checkpointing_kwargs={"use_reentrant": False})
    else:
        model = AutoModelForCausalLM.from_pretrained(str(base), **load_options).to(args.device)
    model.config.use_cache = False
    target_modules = "all-linear" if method == "qlora" else ["q_proj", "v_proj"]
    model = get_peft_model(model, LoraConfig(task_type=TaskType.CAUSAL_LM, r=args.rank, lora_alpha=2 * args.rank, lora_dropout=0.0, bias="none", target_modules=target_modules))
    params = [p for p in model.parameters() if p.requires_grad]
    if not params or any("lora_" not in name for name, p in model.named_parameters() if p.requires_grad):
        raise ValueError("Unexpected trainable parameters")
    optimizer = torch.optim.AdamW(params, lr=args.learning_rate)
    trainable, total = model.get_nb_trainable_parameters()

    def loss_for(example):
        ids, labels = example
        tokens = torch.tensor([ids], device=args.device)
        targets = torch.tensor([labels], device=args.device)
        loss = model(input_ids=tokens, attention_mask=torch.ones_like(tokens), labels=targets).loss
        if not bool(torch.isfinite(loss).item()):
            raise ValueError("Nonfinite loss")
        return loss

    def validation_loss():
        model.eval()
        weighted, count = 0.0, 0
        with torch.no_grad():
            for example in encoded["validation"]:
                n = sum(x != -100 for x in example[1][1:])
                weighted += float(loss_for(example).item()) * n
                count += n
        if not count:
            raise ValueError("No validation answer tokens")
        return weighted / count

    before = validation_loss()
    history = []
    for epoch in range(args.epochs):
        model.train()
        order = list(range(len(encoded["train"])))
        rng.shuffle(order)
        weighted, count = 0.0, 0
        for index in order:
            example = encoded["train"][index]
            optimizer.zero_grad(set_to_none=True)
            loss = loss_for(example)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0, error_if_nonfinite=True)
            optimizer.step()
            n = sum(x != -100 for x in example[1][1:])
            weighted += float(loss.item()) * n
            count += n
        item = {"epoch": epoch + 1, "trainLoss": weighted / count, "validationLoss": validation_loss()}
        history.append(item)
        print(json.dumps(item), file=sys.stderr, flush=True)

    # Recheck base files before saving; the user must keep the source immutable.
    if local_model_info(base)[2] != base_files:
        raise ValueError("Base model files changed during training")
    out.mkdir(exist_ok=False)
    model.save_pretrained(str(out), safe_serialization=True, save_embedding_layers=False)
    adapter = out / "adapter_model.safetensors"
    if not adapter.is_file():
        raise ValueError("Adapter was not written")
    adapter_hash = hash_regular_file(adapter)
    adapter_config_hash = hash_regular_file(out / "adapter_config.json")
    report = {
        "schema": SCHEMA, "runKind": run_kind, "syntheticOnly": True, "dataset": manifest,
        "review": review, "baseFiles": base_files, "baseModelType": config["model_type"],
        "versions": {"torch": torch.__version__, "transformers": transformers.__version__, "peft": peft.__version__},
        "configuration": {"device": args.device, "method": method, "dtype": args.dtype, "epochs": args.epochs, "rank": args.rank, "learningRate": args.learning_rate, "seed": args.seed, "contextLimit": limit, "targetModules": target_modules,
                          "quantization": {"type": "nf4", "bits": 4, "doubleQuantization": True} if method == "qlora" else None},
        "hardware": hardware,
        "trainableParameters": trainable, "totalParameters": total,
        "validationLossBefore": before, "epochs": history, "adapterSha256": adapter_hash, "adapterConfigSha256": adapter_config_hash,
        "limitations": ["Validation loss is not semantic accuracy.", "Reviewer authenticity is unverified.", "Seed does not ensure bitwise reproducibility across hardware.", "Not deployed, no benchmark or promotion performed."],
    }
    # Publish completion marker only after the entire JSON has been written.
    temporary = out / ".financeos-run.json.tmp"
    with temporary.open("x", encoding="utf-8") as stream:
        json.dump(report, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(out / "financeos-run.json")
    print(json.dumps(report, ensure_ascii=False, allow_nan=False))
    return report


PLAN_SCHEMA = "financeos-training-plan-v1"


def parse_training_plan(raw):
    if not isinstance(raw, dict) or set(raw) != {"schema", "datasetHash", "options"} or raw["schema"] != PLAN_SCHEMA or not isinstance(raw["datasetHash"], str) or not re.fullmatch(r"[a-f0-9]{64}", raw["datasetHash"]):
        raise ValueError("Invalid training plan")
    o = raw["options"]
    if not isinstance(o, dict) or set(o) != {"method", "device", "dtype", "epochs", "rank", "learningRate", "maxLength", "seed"}:
        raise ValueError("Invalid training options")
    for key in ("epochs", "rank", "maxLength", "seed"):
        if type(o[key]) is not int:
            raise ValueError("Integer training option required")
    if type(o["learningRate"]) not in {int, float} or o["device"] not in ("cpu", "cuda") or o["dtype"] not in ("float32", "bfloat16"):
        raise ValueError("Invalid training options")
    validated_options(argparse.Namespace(method=o["method"], device=o["device"], dtype=o["dtype"], epochs=o["epochs"], rank=o["rank"],
                                        learning_rate=o["learningRate"], max_length=o["maxLength"], seed=o["seed"]))
    return raw


def load_training_plan(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(16385)
    if not raw or len(raw) > 16384:
        raise ValueError("Invalid plan size")
    return parse_training_plan(json.loads(raw.decode("utf-8")))


def apply_training_plan(args, plan):
    o = plan["options"]
    for key, value in o.items():
        setattr(args, {"learningRate": "learning_rate", "maxLength": "max_length"}.get(key, key), value)
    return args


def require_plan_review(plan, review):
    if not isinstance(review, dict) or review.get("datasetHash") != plan["datasetHash"]:
        raise ValueError("Training plan does not match current reviewed corpus")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    plan = sub.add_parser("plan", help="Inspect synthetic corpus without ML dependencies")
    plan.add_argument("--review")
    run = sub.add_parser("train")
    for key in ("model", "output", "review"):
        run.add_argument("--" + key, required=True)
    run.add_argument("--train-confirmed", action="store_true", required=True)
    check = sub.add_parser("preflight", help="Inspect local tokenizer and synthetic corpus without loading weights")
    check.add_argument("--model", required=True)
    check.add_argument("--review")
    for action in (run, check):
        action.add_argument("--method", choices=["lora", "qlora"], default="lora")
        action.add_argument("--device", choices=["cpu", "cuda"], required=True)
        action.add_argument("--dtype", choices=["float32", "bfloat16"], default="float32")
        action.add_argument("--epochs", type=int, default=1)
        action.add_argument("--rank", type=int, default=8)
        action.add_argument("--learning-rate", type=float, default=1e-4)
        action.add_argument("--max-length", type=int, default=4096)
        action.add_argument("--seed", type=int, default=42)
    for name in ("preflight-plan", "train-plan"):
        command = sub.add_parser(name, help="Use explicit FinanceOS Training Center JSON plan")
        command.add_argument("--plan-file", required=True)
        command.add_argument("--model", required=True)
        command.add_argument("--review", required=True)
        if name == "train-plan":
            command.add_argument("--output", required=True)
            command.add_argument("--train-confirmed", action="store_true", required=True)
    args = parser.parse_args(argv)
    try:
        if args.action == "plan":
            manifest = json.loads(node("export-ai-training-data.mjs", "manifest", "--synthetic-only"))
            review = json.loads(node("review-ai-training-data.mjs", "check", Path(args.review).resolve(strict=True))) if args.review else None
            print(json.dumps({"schema": SCHEMA, "dataset": manifest, "review": review, "readyByReview": bool(review and review.get("allExamplesMarkedPass")), "weightsModified": False}, ensure_ascii=False))
        elif args.action == "preflight":
            print(json.dumps(preflight(args), ensure_ascii=False, allow_nan=False))
        elif args.action in {"preflight-plan", "train-plan"}:
            training_plan = load_training_plan(args.plan_file)
            apply_training_plan(args, training_plan)
            if args.action == "preflight-plan":
                result = preflight(args)
                require_plan_review(training_plan, result["review"])
                result["plan"] = training_plan
                print(json.dumps(result, ensure_ascii=False, allow_nan=False))
            else:
                manifest, review, rows = load_reviewed_corpus(args.review)
                require_plan_review(training_plan, review)
                fit_adapter(args, manifest, review, rows, run_kind="reviewed-corpus")
        else:
            train(args)
        return 0
    except (ValueError, OSError, RuntimeError, ImportError, subprocess.SubprocessError, KeyError, TypeError) as exc:
        print("Fine-tuning failed: " + type(exc).__name__ + ". Check local prerequisites, review, model, template and output.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
