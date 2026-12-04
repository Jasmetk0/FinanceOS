import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
import finetune as ft


class Template:
    def __init__(self, prefix, full):
        self.prefix = prefix
        self.full = full

    def apply_chat_template(self, messages, **kwargs):
        return self.prefix if kwargs["add_generation_prompt"] else self.full


ROW = {"messages": [{"role": "user", "content": "synthetic"}, {"role": "assistant", "content": '{"summary":"test","evidenceIds":["a"]}'}]}


class TrainingTests(unittest.TestCase):
    def test_mask_only_assistant_tokens_and_fail_closed(self):
        self.assertEqual(ft.encode_example(Template([1, 2], [1, 2, 3, 4]), ROW, 4), ([1, 2, 3, 4], [-100, -100, 3, 4]))
        for prefix, full, limit in [([1, 2], [1, 3, 4], 5), ([1], [1, 2, 3], 2), ([1], [1], 5), ([], [1, 2], 5)]:
            with self.assertRaises(ValueError):
                ft.encode_example(Template(prefix, full), ROW, limit)

    def test_hash_count_and_structure(self):
        data = (json.dumps(ROW) + "\n").encode()
        manifest = {"sha256": hashlib.sha256(data).hexdigest(), "count": 1}
        self.assertEqual(ft.parse_rows(data, manifest), [ROW])
        for bad in [{**manifest, "count": 2}, {**manifest, "sha256": "bad"}]:
            with self.assertRaises(ValueError):
                ft.parse_rows(data, bad)
        invalid = b'{"messages":[]}\n'
        with self.assertRaises(ValueError):
            ft.parse_rows(invalid, {"sha256": ft.sha(invalid), "count": 1})

    def test_review_gate_before_any_export(self):
        with tempfile.TemporaryDirectory() as d:
            review = Path(d) / "review.json"
            review.write_text("{}")
            with patch.object(ft, "node", side_effect=[b"{}", b'{"allExamplesMarkedPass":false}']) as node:
                with self.assertRaises(ValueError):
                    ft.load_reviewed_corpus(review)
                self.assertEqual(node.call_count, 2)

    def test_qlora_is_explicit_and_never_falls_back_to_cpu(self):
        opts = SimpleNamespace(epochs=1, rank=8, max_length=4096, seed=42, learning_rate=0.0001, device="cpu", dtype="float32", method="qlora")
        with self.assertRaises(ValueError):
            ft.validated_options(opts)
        opts.device = "cuda"
        ft.validated_options(opts)
        fake = SimpleNamespace(__version__="fixture", cuda=SimpleNamespace(is_available=lambda: False))
        with self.assertRaises(ValueError):
            ft.device_info(fake, opts)
        opts.method = "unknown"
        with self.assertRaises(ValueError):
            ft.validated_options(opts)

    def test_local_model_and_options_reject_unsafe_inputs(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            (p / "config.json").write_text('{"model_type":"qwen2"}')
            with self.assertRaises(ValueError):
                ft.local_model_info(p)
            (p / "model.safetensors").write_bytes(b"fixture")
            self.assertEqual(len(ft.local_model_info(p)[2]), 2)
            (p / "config.json").write_text('{"model_type":"qwen2","quantization_config":{ "bits":4 }}')
            with self.assertRaises(ValueError):
                ft.local_model_info(p)
        opts = SimpleNamespace(epochs=1, rank=8, max_length=4096, seed=42, learning_rate=0.0001, device="cpu", dtype="float32")
        ft.validated_options(opts)
        opts.learning_rate = float("nan")
        with self.assertRaises(ValueError):
            ft.validated_options(opts)


if __name__ == "__main__":
    unittest.main()
