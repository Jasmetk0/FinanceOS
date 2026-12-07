"""Real CPU LoRA integration smoke; random tiny model, no real dataset review."""
import contextlib
import hashlib
import io
import json
import math
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", DO_NOT_TRACK="1")
import torch
import peft
from peft import PeftModel
from safetensors.torch import load_file
from tokenizers import Tokenizer, models, pre_tokenizers, decoders
from transformers import AutoModelForCausalLM, AutoTokenizer, LlamaConfig, LlamaForCausalLM, PreTrainedTokenizerFast
from finetune import fit_adapter, local_model_info, encode_example, parse_rows, sha
from adapter_runtime import load_runtime, generate_case, prompt_tokens


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def make_base(directory):
    special = ["<pad>", "<unk>", "<bos>", "<eos>", "<user>", "<assistant>"]
    vocab = {token: i for i, token in enumerate(special + sorted(pre_tokenizers.ByteLevel.alphabet()))}
    backend = Tokenizer(models.BPE(vocab=vocab, merges=[], unk_token="<unk>"))
    backend.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=False)
    backend.decoder = decoders.ByteLevel()
    tokenizer = PreTrainedTokenizerFast(tokenizer_object=backend, pad_token="<pad>", unk_token="<unk>", bos_token="<bos>", eos_token="<eos>", additional_special_tokens=["<user>", "<assistant>"])
    tokenizer.chat_template = "{% for m in messages %}{{ '<' + m['role'] + '>' + m['content'] + '<eos>' }}{% endfor %}{% if add_generation_prompt %}{{ '<assistant>' }}{% endif %}"
    tokenizer.save_pretrained(str(directory))
    torch.manual_seed(7)
    model = LlamaForCausalLM(LlamaConfig(
        vocab_size=len(tokenizer), hidden_size=32, intermediate_size=64,
        num_hidden_layers=1, num_attention_heads=4, num_key_value_heads=2,
        max_position_embeddings=256, bos_token_id=tokenizer.bos_token_id,
        eos_token_id=tokenizer.eos_token_id, pad_token_id=tokenizer.pad_token_id,
        tie_word_embeddings=False,
    ))
    model.save_pretrained(str(directory), safe_serialization=True)


def fixture(question, summary):
    return {"messages": [{"role": "user", "content": question},
                         {"role": "assistant", "content": json.dumps({"summary": summary, "evidenceIds": ["fixture"]}, ensure_ascii=False)}]}


def smoke():
    torch.set_num_threads(1)
    with tempfile.TemporaryDirectory(prefix="financeos-lora-smoke-") as tmp:
        base = Path(tmp) / "base"
        base.mkdir()
        output = Path(tmp) / "adapter"
        make_base(base)
        before_files = local_model_info(base)[2]
        original = AutoModelForCausalLM.from_pretrained(str(base), local_files_only=True, trust_remote_code=False, use_safetensors=True).eval()
        rows = {"train": [fixture("Fiktivní příjem?", "Podklad: 10 Kč."), fixture("Fiktivní výdaj?", "Podklad: 20 Kč.")],
                "validation": [fixture("Fiktivní zůstatek?", "Nedoložen.")]}
        manifest = {"schema": "financeos-lora-smoke-fixture-v1", "syntheticOnly": True}
        for split, examples in rows.items():
            raw = "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in examples).encode("utf-8")
            manifest[split] = {"count": len(examples), "sha256": sha(raw)}
            rows[split] = parse_rows(raw, manifest[split])
        tokenizer = AutoTokenizer.from_pretrained(str(base), local_files_only=True, trust_remote_code=False)
        ids, labels = encode_example(tokenizer, rows["validation"][0], 256)
        require(0 < labels.count(-100) < len(ids), "Expected masked prefix and assistant tokens")
        tokens = torch.tensor([ids])
        with torch.no_grad():
            base_logits = original(input_ids=tokens).logits.detach().clone()
        args = SimpleNamespace(model=str(base), output=str(output), device="cpu", dtype="float32",
                               rank=2, epochs=2, learning_rate=0.001, max_length=256, seed=42)
        captured = {}
        original_wrap = peft.get_peft_model

        def capture(*args, **kwargs):
            wrapped = original_wrap(*args, **kwargs)
            captured["model"] = wrapped
            captured["initial_adapter"] = {name: p.detach().clone() for name, p in wrapped.named_parameters() if p.requires_grad}
            captured["initial_frozen"] = {name: p.detach().clone() for name, p in wrapped.named_parameters() if not p.requires_grad}
            return wrapped

        # Test-only capture; same actual training loop, no forged review.
        with patch.object(peft, "get_peft_model", side_effect=capture), contextlib.redirect_stdout(io.StringIO()):
            report = fit_adapter(args, manifest, None, rows, run_kind="synthetic-smoke")
        trained = captured["model"].eval()
        parameters = dict(trained.named_parameters())
        require(all(torch.equal(parameters[n], v) for n, v in captured["initial_frozen"].items()), "Frozen tensors changed")
        changed = sum(not torch.equal(parameters[n], v) for n, v in captured["initial_adapter"].items())
        require(changed > 0, "No LoRA parameter tensor changed")
        require(local_model_info(base)[2] == before_files, "Base model files changed")
        require(report["runKind"] == "synthetic-smoke" and report["review"] is None, "Smoke mislabeled")
        require(report["trainableParameters"] > 0 and report["trainableParameters"] < report["totalParameters"], "Unexpected parameter counts")
        require(len(report["epochs"]) == 2, "Epoch count mismatch")
        require(math.isfinite(report["validationLossBefore"]) and all(math.isfinite(e[k]) for e in report["epochs"] for k in ("trainLoss", "validationLoss")), "Nonfinite metric")
        adapter_path = output / "adapter_model.safetensors"
        require(report["adapterSha256"] == hashlib.sha256(adapter_path.read_bytes()).hexdigest(), "Adapter hash mismatch")
        require(report["adapterConfigSha256"] == hashlib.sha256((output / "adapter_config.json").read_bytes()).hexdigest(), "Adapter config hash mismatch")
        saved = load_file(str(adapter_path))
        require(bool(saved) and all("lora_" in n for n in saved), "Unexpected saved tensors")
        require(not (output / "model.safetensors").exists(), "Full base weights exported")
        require(json.loads((output / "financeos-run.json").read_text(encoding="utf-8")) == report, "Run report mismatch")

        fresh = AutoModelForCausalLM.from_pretrained(str(base), local_files_only=True, trust_remote_code=False, use_safetensors=True)
        reloaded = PeftModel.from_pretrained(fresh, str(output), local_files_only=True, is_trainable=False).eval()
        with torch.no_grad():
            trained_logits = trained(input_ids=tokens).logits
            reloaded_logits = reloaded(input_ids=tokens).logits
            with reloaded.disable_adapter():
                disabled_logits = reloaded(input_ids=tokens).logits
        torch.testing.assert_close(reloaded_logits, trained_logits, rtol=1e-5, atol=1e-6)
        torch.testing.assert_close(disabled_logits, base_logits, rtol=1e-5, atol=1e-6)
        delta = float((reloaded_logits - base_logits).abs().max().item())
        require(math.isfinite(delta) and delta > 1e-7, "Adapter did not change logits")
        # Exercise the new production runtime loader and real greedy decoding
        # on the random tiny fixture, not a forged reviewed-corpus report.
        runtime, runtime_tokenizer = load_runtime(base, output, "cpu", 2)
        runtime_ids = prompt_tokens(runtime_tokenizer, "Fiktivní příjem?", 256, 4)
        with runtime.disable_adapter():
            baseline_output = generate_case(runtime, runtime_tokenizer, runtime_ids, "cpu", 4)
        adapter_output = generate_case(runtime, runtime_tokenizer, runtime_ids, "cpu", 4)
        require(all(set(x) == {"latencyMs", "stopped", "content"} and isinstance(x["content"], str)
                    for x in (baseline_output, adapter_output)), "Runtime generation failed")
        require(local_model_info(base)[2] == before_files, "Runtime modified base files")
        return {"schema": "financeos-lora-smoke-result-v1", "randomTinyModel": True,
                "syntheticOnly": True, "trainRows": 2, "validationRows": 1,
                "trainableParameters": report["trainableParameters"], "totalParameters": report["totalParameters"],
                "changedAdapterTensors": changed, "frozenTensorsUnchanged": len(captured["initial_frozen"]),
                "baseFilesUnchanged": True, "adapterReloadMatches": True, "disabledAdapterMatchesBase": True,
                "maxLogitDifference": delta, "validationLossBefore": report["validationLossBefore"],
                "epochs": report["epochs"], "versions": report["versions"],
                "semanticQualityMeasured": False, "deployable": False, "pairedRuntimeGenerationTested": True}


if __name__ == "__main__":
    print(json.dumps(smoke(), indent=2, allow_nan=False))
