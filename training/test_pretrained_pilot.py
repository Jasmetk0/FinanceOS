import unittest
import tempfile
from pathlib import Path
import pretrained_pilot as pilot


class PretrainedPilotTests(unittest.TestCase):
    def test_fixed_corpus_is_mechanics_only_and_separate(self):
        manifest, rows = pilot.corpus()
        self.assertEqual(manifest["schema"], "financeos-pretrained-pilot-fixture-v1")
        self.assertEqual(manifest["train"]["count"], 8)
        self.assertEqual(manifest["validation"]["count"], 3)
        self.assertTrue(manifest["syntheticOnly"])
        self.assertEqual(manifest, pilot.corpus()[0])
        train = {r["messages"][0]["content"] for r in rows["train"]}
        validation = {r["messages"][0]["content"] for r in rows["validation"]}
        self.assertFalse(train & validation)

    def test_model_allowlist_rejects_missing_extra_and_unpinned_weights(self):
        with tempfile.TemporaryDirectory() as d:
            base = Path(d)
            with self.assertRaises(ValueError):
                pilot.require_model(base)
            for name in pilot.FILES:
                (base / name).write_bytes(b"fixture")
            (base / "config.json").write_text('{"model_type":"llama"}')
            with self.assertRaises(ValueError):
                pilot.require_model(base)
            (base / "training_args.bin").write_bytes(b"unsafe fixture")
            with self.assertRaises(ValueError):
                pilot.require_model(base)


if __name__ == "__main__":
    unittest.main()
