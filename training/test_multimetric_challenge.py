import copy
import unittest
from multimetric import fixture
from multimetric_diversity import load_extra
from multimetric_challenge import load_challenge,validate_challenge,error_kind,run,KINDS

class ChallengeTests(unittest.TestCase):
    def test_error_categories(self):
        for a,b,expected in [
            (["a"],["a"],"exact"),([],[],"exact"),([],["a"],"missed-abstention"),
            (["a"],[],"false-abstention"),(["a"],["b"],"wrong-metrics"),
            (["a","b"],["a","c"],"mixed-extra-missing"),
            (["a","b"],["a"],"missing-metrics"),(["a"],["a","b"],"extra-metrics")]:
            self.assertEqual(error_kind(a,b),expected)

    def test_fixture_and_leakage(self):
        original,_=fixture()
        extra,_=load_extra(original)
        rows,digest=load_challenge(original,extra)
        self.assertEqual(len(rows),96)
        self.assertEqual(len(digest),64)
        self.assertEqual(load_challenge(original,extra),(rows,digest))
        raw={"schema":"financeos-multimetric-challenge-fixture-v1","trainingEligible":False,"independentReview":False,"rows":rows}
        for source in [original["scopes"]["budget"][s] for s in ("train","validation","evaluation")]+[extra["budget"]]:
            bad=copy.deepcopy(raw)
            bad["rows"][0]["question"]=source[0]["question"].upper()+"!"
            with self.assertRaises(ValueError):
                validate_challenge(bad,original,extra)
        bad=copy.deepcopy(raw);bad["trainingEligible"]=True
        with self.assertRaises(ValueError):
            validate_challenge(bad,original,extra)

    def test_complete_comparison(self):
        report=run()
        self.assertFalse(report["trainingEligible"])
        self.assertFalse(report["executionAuthorized"])
        self.assertEqual(report["trainingCount"],204)
        self.assertEqual(len(report["reports"]),8)
        for arm in report["reports"].values():
            self.assertEqual(arm["total"]["count"],96)
            self.assertEqual(sum(arm["total"]["errors"].values()),96)
            self.assertEqual(arm["total"]["emptyCount"],32)
            self.assertEqual(set(arm["byKind"]),set(KINDS))
            self.assertEqual(sum(v["count"] for v in arm["byScope"].values()),96)
            self.assertEqual(len(arm["observations"]),96)

if __name__=="__main__":
    unittest.main()
