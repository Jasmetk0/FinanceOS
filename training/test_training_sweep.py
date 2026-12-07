import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import training_sweep as sweep


class TrainingSweepTests(unittest.TestCase):
    def test_fixed_design_changes_exactly_one_factor(self):
        plans = sweep.sweep_plans("a" * 64, "cpu")
        self.assertEqual(len(plans), 4)
        baseline = plans[0]["plan"]["options"]
        self.assertEqual(baseline["rank"], 8)
        for variant, factor in zip(plans[1:], ("learningRate", "rank", "epochs")):
            options = variant["plan"]["options"]
            self.assertEqual([k for k in baseline if baseline[k] != options[k]], [factor])
        with self.assertRaises(ValueError):
            sweep.sweep_plans("a" * 64, "cpu", max_length=8193)

    def test_sequential_run_frozen_review_and_completion_marker(self):
        for fail in (False, True):
            with self.subTest(fail=fail), tempfile.TemporaryDirectory() as d:
                root = Path(d)
                base = root / "base"
                base.mkdir()
                review_file = root / "review.json"
                review_file.write_text("{}")
                output = root / "output"
                args = SimpleNamespace(model=base, output=output, review=review_file, device="cpu", max_length=4096, seed=42)
                manifest = {"schema": "fixture"}
                review = {"datasetHash": "a" * 64, "reviewHash": "b" * 64}
                files = [{"name": "config.json", "sha256": "c" * 64}]
                cfg = {"model_type": "llama", "max_position_embeddings": 2048}
                calls = []
                reports = {}

                def fake_run(command, **kwargs):
                    plan = json.loads(Path(command[command.index("--plan-file") + 1]).read_text())
                    opts = plan["options"]
                    target = Path(command[command.index("--output") + 1])
                    calls.append(target.name)
                    self.assertFalse((output / "manifest.json").exists())
                    self.assertEqual(Path(command[command.index("--review") + 1]), output / "training-review.json")
                    self.assertIn("--train-confirmed", command)
                    if fail and len(calls) == 2:
                        raise ValueError("fixture failure")
                    target.mkdir()
                    reports[target] = {"dataset": manifest, "review": review, "baseFiles": files, "baseModelType": "llama",
                                       "configuration": {"device": "cpu", "method": "lora", "dtype": "float32", "epochs": opts["epochs"],
                                                         "rank": opts["rank"], "learningRate": opts["learningRate"], "seed": opts["seed"],
                                                         "contextLimit": 2048, "targetModules": ["q_proj", "v_proj"], "quantization": None},
                                       "epochs": [{"epoch": n+1, "validationLoss": 3.5, "trainLoss": 3.0} for n in range(opts["epochs"])],
                                       "validationLossBefore": 4.0, "versions": {"torch": "fixture"},
                                       "hardware": {"device": "cpu"}, "trainableParameters": 128, "totalParameters": 10000}

                with patch.object(sweep, "load_reviewed_corpus", return_value=(manifest, review, {})), \
                     patch.object(sweep, "local_model_info", return_value=(base, cfg, files)), \
                     patch.object(sweep.subprocess, "run", side_effect=fake_run), \
                     patch.object(sweep, "verify_model_files", side_effect=lambda b, t: {"configMatch": "matched", "trainingReport": reports[t]}), \
                     patch.object(sweep, "bridge", return_value={"fixture": True}):
                    if fail:
                        with self.assertRaises(ValueError):
                            sweep.run(args)
                        self.assertFalse((output / "manifest.json").exists())
                        self.assertEqual(calls, ["baseline", "lower-learning-rate"])
                    else:
                        result = sweep.run(args)
                        self.assertEqual(calls, [name for name, _ in sweep.VARIANTS])
                        self.assertEqual(result, json.loads((output / "manifest.json").read_text()))
                        self.assertTrue(result["complete"])
                        self.assertFalse(result["holdoutUsed"])
                        self.assertFalse(result["deployable"])
                        self.assertIsNone(result["selection"])
                        self.assertEqual(len(result["runs"]), 4)
                        self.assertEqual(result["runs"][0]["validationLossChange"], -0.5)

    def test_environment_comparability_and_review_binding(self):
        a = {"versions": {"torch": "fixture"}, "hardware": {"device": "cuda", "freeBytes": 100}, "validationLossBefore": 4.0}
        self.assertTrue(sweep.comparable_environment(a, {**a, "hardware": {"device": "cuda", "freeBytes": 80}}))
        self.assertFalse(sweep.comparable_environment(a, {**a, "validationLossBefore": 3.0}))
        self.assertFalse(sweep.comparable_environment(a, {**a, "versions": {"torch": "different"}}))
        variant = sweep.sweep_plans("a" * 64, "cpu")[0]
        with self.assertRaises(ValueError):
            sweep.validate_run({"dataset": {}}, variant, {"schema": "expected"}, {}, [], "llama", 2048)


if __name__ == "__main__":
    unittest.main()
