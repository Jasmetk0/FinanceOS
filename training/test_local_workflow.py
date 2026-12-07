import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import local_workflow as wf


class LocalWorkflowTests(unittest.TestCase):
    def test_preflight_binds_review_and_does_not_load_weights(self):
        with tempfile.TemporaryDirectory() as d:
            base = Path(d)
            review_path = base / "review.json"
            review_path.write_text("{}")
            args = SimpleNamespace(device="cpu", max_length=4096, seed=42)
            review = {"datasetHash": "a" * 64, "reviewHash": "b" * 64}
            dataset = {"fixture": True}
            files = [{"name": "config.json", "sha256": "c" * 64}]
            diagnostic = {"dataset": dataset, "review": review, "readyByReview": True,
                          "weightsLoaded": False, "weightsModified": False,
                          "baseFiles": files, "modelType": "llama"}
            with patch.object(wf.ft, "load_reviewed_corpus", return_value=(dataset, review, {})), \
                 patch.object(wf.ft, "preflight", return_value=diagnostic), \
                 patch.object(wf.ft, "local_model_info", return_value=(base, {"model_type": "llama"}, files)):
                plan = wf.preflight(args, base, review_path)
                self.assertEqual(len(plan["plans"]), 4)
                self.assertEqual(plan["reviewFileSha256"], wf.ft.sha(b"{}"))
                self.assertFalse(plan["deployable"])
                diagnostic["weightsLoaded"] = True
                with self.assertRaises(ValueError):
                    wf.preflight(args, base, review_path)

    def test_start_requires_fresh_workspace_and_stops_before_evaluation_on_failure(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            base, workspace, review = root / "base", root / "workspace", root / "review.json"
            base.mkdir()
            review.write_text("{}")
            args = SimpleNamespace(model=base, workspace=workspace, review=review, device="cpu", max_length=4096, seed=42)
            with patch.object(wf, "preflight", return_value={"fixture": True}), \
                 patch.object(wf.sweep, "run", side_effect=ValueError("fixture failure")), \
                 patch.object(wf, "benchmark") as benchmark:
                with self.assertRaises(ValueError):
                    wf.start(args)
                benchmark.assert_not_called()
                self.assertTrue((workspace / "preflight.json").is_file())
                self.assertFalse((workspace / "awaiting-review.json").exists())
                with self.assertRaises(ValueError):
                    wf.start(args)
            with self.assertRaises(ValueError):
                wf.paths(base, base / "nested", fresh=True)

    def test_benchmark_copies_original_reviews_and_finish_checks_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            base, workspace = root / "base", root / "workspace"
            base.mkdir()
            workspace.mkdir()
            training = workspace / "training"
            training.mkdir()
            raw = b"{}"
            (workspace / "training-review.json").write_bytes(raw)
            plans = wf.sweep.sweep_plans("a" * 64, "cpu")
            plan = {"schema": wf.SCHEMA, "stage": "preflight", "holdoutUsed": False, "deployable": False,
                    "reviewFileSha256": wf.ft.sha(raw), "plans": plans, "dataset": {},
                    "reviewHash": "b" * 64, "diagnostics": {"baseFiles": []}}
            wf.sweep.write_json(workspace / "preflight.json", plan)
            reports = [{"dataset": {}, "review": {"reviewHash": "b" * 64}, "baseFiles": []}] * 4
            frozen = ("source-hash", plans, reports, [])

            def fake_evaluation(args):
                args.output.mkdir()
                for variant in plans:
                    directory = args.output / variant["id"]
                    directory.mkdir()
                    for name in ("base-bundle.json", "adapter-bundle.json"):
                        (directory / name).write_bytes(b'{"review":"pending"}')
                result = {"sourceManifestSha256": "source-hash", "holdoutUsed": False, "complete": True}
                wf.sweep.write_json(args.output / "manifest.json", result)
                return result

            args = SimpleNamespace(model=base, workspace=workspace, device="cpu")
            with patch.object(wf.evaluation, "checked_sweep", return_value=frozen), \
                 patch.object(wf.evaluation, "run", side_effect=fake_evaluation):
                marker = wf.benchmark(args, base, workspace)
                self.assertEqual(marker["stage"], "awaiting-manual-review")
                self.assertTrue(marker["semanticReviewRequired"])
                self.assertEqual(json.loads((workspace / "awaiting-review.json").read_text()), marker)
                copied = workspace / "reviewed" / "baseline" / "base-bundle.json"
                self.assertEqual(copied.read_bytes(), b'{"review":"pending"}')
                copied.write_bytes(b'{"review":"manual"}')
                self.assertEqual((workspace / "evaluation" / "baseline" / "base-bundle.json").read_bytes(),
                                 b'{"review":"pending"}')
                with self.assertRaises(ValueError):
                    wf.benchmark(args, base, workspace)
            recommendation = {"sourceManifestSha256": "source-hash",
                              "evaluationManifestSha256": marker["evaluationManifestSha256"],
                              "holdoutUsed": False, "deployable": False, "recommendedCandidates": []}
            with patch.object(wf.selection, "run", return_value=recommendation):
                result = wf.finish(args)
                self.assertEqual(result["recommendation"], recommendation)
                self.assertFalse(result["deployable"])
            with patch.object(wf.selection, "run", return_value={**recommendation, "evaluationManifestSha256": "changed"}):
                with self.assertRaises(ValueError):
                    wf.finish(args)


if __name__ == "__main__":
    unittest.main()
