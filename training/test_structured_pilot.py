import unittest
import json
import tempfile
from pathlib import Path
import structured_pilot as pilot


class StructuredPilotTests(unittest.TestCase):
    def test_fixed_split_counts_and_no_prompt_overlap(self):
        manifest, rows = pilot.corpus()
        self.assertEqual([manifest[k]["count"] for k in ("train", "validation", "evaluation")], [24, 8, 8])
        self.assertEqual(manifest, pilot.corpus()[0])
        prompts = [{r["messages"][0]["content"] for r in rows[k]} for k in ("train", "validation", "evaluation")]
        self.assertEqual(len(set.union(*prompts)), 40)
        self.assertEqual(pilot.RATES, {"conservative": 0.0001, "higher-rate": 0.001})

    def test_diagnostics_distinguish_format_exact_match_and_noncompletion(self):
        expected = {"summary": "Zůstatek je 1017 Kč.", "evidenceIds": ["pilot"]}
        def run(content, stopped=True):
            return pilot.diagnostics({"content": content, "stopped": stopped}, expected)
        self.assertEqual(run(json.dumps(expected)), {"validFormat": True, "exactExpected": True})
        self.assertEqual(run(json.dumps({**expected, "summary": "1017 Kč"})), {"validFormat": True, "exactExpected": False})
        for invalid in ("not json", '{"summary":"a","summary":"b","evidenceIds":["pilot"]}',
                        json.dumps({**expected, "evidenceIds": ["wrong"]}),
                        json.dumps({**expected, "extra": 1}), json.dumps({**expected, "summary": "  "})):
            self.assertEqual(run(invalid), {"validFormat": False, "exactExpected": False})
        self.assertEqual(run(json.dumps(expected), False), {"validFormat": False, "exactExpected": False})

    def test_qwen_checkpoint_rejects_unpinned_or_extra_files(self):
        with tempfile.TemporaryDirectory() as d:
            base = Path(d)
            with self.assertRaises(ValueError):
                pilot.require_checkpoint(base, "unknown")
            with self.assertRaises(ValueError):
                pilot.require_checkpoint(base, "qwen25")
            for name in pilot.QWEN_FILES:
                (base / name).write_bytes(b"fixture")
            (base / "config.json").write_text('{"model_type":"qwen2"}')
            with self.assertRaises(ValueError):
                pilot.require_checkpoint(base, "qwen25")
            (base / "extra.bin").write_bytes(b"fixture")
            with self.assertRaises(ValueError):
                pilot.require_checkpoint(base, "qwen25")


if __name__ == "__main__":
    unittest.main()
