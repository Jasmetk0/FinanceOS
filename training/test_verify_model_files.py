import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from verify_model_files import verify_model_files, main
from finetune import hash_regular_file, local_model_info


class VerificationTests(unittest.TestCase):
    def fixture(self, root):
        base, adapter = root / "base", root / "adapter"
        base.mkdir()
        adapter.mkdir()
        (base / "config.json").write_text('{"model_type":"llama"}')
        (base / "model.safetensors").write_bytes(b"synthetic fixture only")
        (adapter / "adapter_model.safetensors").write_bytes(b"adapter fixture")
        (adapter / "adapter_config.json").write_text("{}")
        report = {"schema": "financeos-lora-run-v1", "runKind": "reviewed-corpus", "syntheticOnly": True,
                  "baseModelType": "llama", "baseFiles": local_model_info(base)[2],
                  "adapterSha256": hash_regular_file(adapter / "adapter_model.safetensors"),
                  "adapterConfigSha256": hash_regular_file(adapter / "adapter_config.json")}
        (adapter / "financeos-run.json").write_text(json.dumps(report))
        return base, adapter, report

    def test_exact_streaming_identity_and_legacy_config(self):
        with tempfile.TemporaryDirectory() as d:
            base, adapter, report = self.fixture(Path(d))
            result = verify_model_files(base, adapter)
            self.assertEqual(result["configMatch"], "matched")
            self.assertEqual(result["observedAdapterSha256"], hashlib.sha256(b"adapter fixture").hexdigest())
            self.assertFalse(result["deployable"])
            self.assertFalse(result["modelLoaded"])
            self.assertEqual(result["trainingReport"], report)
            del report["adapterConfigSha256"]
            (adapter / "financeos-run.json").write_text(json.dumps(report))
            self.assertEqual(verify_model_files(base, adapter)["configMatch"], "legacy-unbound")

    def test_reject_changed_files_and_untrusted_report_paths(self):
        with tempfile.TemporaryDirectory() as d:
            base, adapter, report = self.fixture(Path(d))
            for path in (base / "model.safetensors", adapter / "adapter_model.safetensors", adapter / "adapter_config.json"):
                original = path.read_bytes()
                path.write_bytes(b"changed")
                with self.assertRaises(ValueError):
                    verify_model_files(base, adapter)
                path.write_bytes(original)
            (base / "extra.json").write_text("{}")
            with self.assertRaises(ValueError):
                verify_model_files(base, adapter)
            (base / "extra.json").unlink()
            bad = {**report, "baseFiles": [{"name": "../secret", "sha256": "a" * 64}]}
            (adapter / "financeos-run.json").write_text(json.dumps(bad))
            self.assertEqual(main(["--model", str(base), "--adapter", str(adapter)]), 1)
            (adapter / "financeos-run.json").write_text(json.dumps({**report, "runKind": "synthetic-smoke"}))
            with self.assertRaises(ValueError):
                verify_model_files(base, adapter)
