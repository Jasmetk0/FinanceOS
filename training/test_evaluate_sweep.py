import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import evaluate_sweep as ev


class SweepEvaluationTests(unittest.TestCase):
    def test_pair_preserves_technical_failure_and_checks_exit_status(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            runtime = {"engine": "transformers-peft", "device": "cpu", "dtype": "float32",
                       "maxNewTokens": 512, "decoding": "greedy-unconstrained"}
            manifest = {"suite": "fixture", "fingerprint": "a", "caseCount": 40, "runtime": runtime,
                        "baseValidResponses": 40, "adapterValidResponses": 39}
            ev.write_json(root / "manifest.json", manifest)
            ev.write_json(root / "base-bundle.json", {})
            ev.write_json(root / "adapter-bundle.json", {})
            prompts = {"suite": "fixture", "fingerprint": "a"}
            rows = [{"id": str(i), "baseVerdict": "pending", "adapterVerdict": "pending",
                     "baseSummary": "fixture"} for i in range(40)]
            rows[0]["adapterVerdict"] = "technical-failure"
            comparison = {"rows": rows, "total": {"cases": 40, "baseTechnical": 0, "adapterTechnical": 1, "pending": 40},
                          "identity": {"fixture": True}, "manifestHash": "m", "baseReportHash": "b", "adapterReportHash": "a"}
            with patch.object(ev, "bridge", return_value=comparison) as bridge:
                result, answers = ev.checked_pair(root, {}, prompts, "cpu", 1)
                self.assertEqual(result["adapterTechnical"], 1)
                self.assertEqual(len(answers), 40)
                self.assertEqual(bridge.call_args.args[0], "compare-development")
                for code in (0, 2, -9):
                    with self.assertRaises(ValueError):
                        ev.checked_pair(root, {}, prompts, "cpu", code)
                rows[1]["baseVerdict"] = "pass"
                with self.assertRaises(ValueError):
                    ev.checked_pair(root, {}, prompts, "cpu", 1)

    def test_run_sequential_development_only_and_atomic_completion(self):
        for fail in (False, True):
            with self.subTest(fail=fail), tempfile.TemporaryDirectory() as d:
                root = Path(d)
                base, source, output = root / "base", root / "sweep", root / "output"
                base.mkdir()
                source.mkdir()
                plans = ev.sweep_plans("a" * 64, "cpu")
                reports = [{"fixture": p["id"]} for p in plans]
                metrics = [{"identity": {"id": p["id"]}, "finalValidationLoss": 3.0} for p in plans]
                frozen = ("source-hash", plans, reports, metrics)
                prompts = {"suite": "fixture", "fingerprint": "a", "cases": [{}] * 40}
                calls = []
                checked = []

                def fake_run(command, **kwargs):
                    self.assertFalse((output / "manifest.json").exists())
                    self.assertEqual(command[command.index("--suite") + 1], "development")
                    self.assertIn("--synthetic-offline-confirmed", command)
                    name = Path(command[command.index("--adapter") + 1]).name
                    calls.append(name)
                    return SimpleNamespace(returncode=1 if name == "higher-rank" else 0)

                def fake_pair(directory, report, p, device, code):
                    checked.append(directory.name)
                    if fail and len(checked) == 2:
                        raise ValueError("fixture failure")
                    self.assertEqual(report["fixture"], directory.name)
                    self.assertEqual(code, 1 if directory.name == "higher-rank" else 0)
                    answers = [(str(i), "pending", "changed" if i == 0 and directory.name == "higher-rank" else "base") for i in range(40)]
                    return {"identity": {"id": directory.name}, "adapterTechnical": code}, answers

                with patch.object(ev, "checked_sweep", return_value=frozen), \
                     patch.object(ev, "bridge", return_value=prompts), \
                     patch.object(ev, "verify_model_files", side_effect=lambda b, p: {"trainingReport": {"fixture": p.name}}), \
                     patch.object(ev.subprocess, "run", side_effect=fake_run), \
                     patch.object(ev, "checked_pair", side_effect=fake_pair):
                    args = SimpleNamespace(model=base, sweep=source, output=output, device="cpu")
                    if fail:
                        with self.assertRaises(ValueError):
                            ev.run(args)
                        self.assertEqual(len(calls), 2)
                        self.assertFalse((output / "manifest.json").exists())
                    else:
                        result = ev.run(args)
                        self.assertEqual(calls, [p["id"] for p in plans])
                        self.assertEqual(result, json.loads((output / "manifest.json").read_text()))
                        self.assertEqual(result["runs"][2]["baseDifferencesFromFirstPair"], 1)
                        self.assertFalse(result["holdoutUsed"])
                        self.assertFalse(result["semanticQualityMeasured"])
                        self.assertFalse(result["deployable"])
                        self.assertIsNone(result["selection"])

    def test_reject_incomplete_sweep_and_oversized_input(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            ev.write_json(root / "manifest.json", {"schema": ev.SWEEP_SCHEMA, "complete": False})
            with self.assertRaises(ValueError):
                ev.checked_sweep(root, root)
            with self.assertRaises(ValueError):
                ev.bounded_json(root / "manifest.json", 1)


if __name__ == "__main__":
    unittest.main()
