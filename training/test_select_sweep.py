import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import select_sweep as select


def candidate(name, rate=95, params=128, epochs=1, **overrides):
    metrics = {"adapterPassRatePct": rate, "adapterCritical": 0, "adapterTechnical": 0,
               "regressed": 0, "improved": 2}
    metrics.update(overrides.pop("metrics", {}))
    complete = overrides.pop("complete", True)
    return {"id": name, "complete": complete, "metrics": metrics,
            "trainableParameters": params, "options": {"epochs": epochs},
            "blockers": select.screen(metrics, complete), **overrides}


class SweepSelectionTests(unittest.TestCase):
    def test_quality_then_cost_exact_ties_and_no_loss_ranking(self):
        rows = [candidate("baseline", 95, finalValidationLoss=0.1),
                candidate("lower-learning-rate", 97.5, finalValidationLoss=3.0),
                candidate("higher-rank", 97.5, params=256, finalValidationLoss=0.01),
                candidate("second-epoch", 97.5, epochs=2)]
        result = select.recommendations(rows, True)
        self.assertEqual(result["rankedCandidates"], ["lower-learning-rate", "second-epoch", "higher-rank", "baseline"])
        self.assertEqual(result["recommendedCandidates"], ["lower-learning-rate"])
        rows[0] = candidate("baseline", 97.5, finalValidationLoss=0.01)
        self.assertEqual(select.recommendations(rows, True)["recommendedCandidates"], ["baseline", "lower-learning-rate"])

    def test_blockers_prevent_unsafe_or_incomplete_recommendation(self):
        for metric, value in (("adapterCritical", 1), ("adapterTechnical", 1), ("regressed", 1), ("improved", 0)):
            bad = candidate("bad", 100, metrics={metric: value})
            self.assertTrue(bad["blockers"])
            self.assertEqual(select.recommendations([bad], True)["recommendedCandidates"], [])
        good = candidate("good")
        pending = candidate("pending", None, complete=False)
        self.assertIn("incomplete-review", select.recommendations([good, pending], True)["blockers"])
        self.assertIn("base-reference-inconsistent", select.recommendations([good], False)["blockers"])
        self.assertEqual(select.recommendations([candidate("low", 87.5), good], True)["recommendedCandidates"], ["good"])

    def test_review_bound_to_original_report_hashes(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            original, reviewed = root / "original", root / "reviewed"
            original.mkdir()
            reviewed.mkdir()
            for p in (original / "manifest.json", reviewed / "base-bundle.json", reviewed / "adapter-bundle.json"):
                p.write_text("{}")
            pair = {"identity": {"fixture": True}, "manifestHash": "m", "baseReportHash": "b", "adapterReportHash": "a"}
            compared = {**pair, "total": {"cases": 40}, "rows": [{}] * 40}
            with patch.object(select, "bridge", return_value=compared):
                self.assertEqual(select.checked_review(reviewed, original, {}, pair), compared)
            with patch.object(select, "bridge", return_value={**compared, "baseReportHash": "changed"}):
                with self.assertRaises(ValueError):
                    select.checked_review(reviewed, original, {}, pair)


if __name__ == "__main__":
    unittest.main()
