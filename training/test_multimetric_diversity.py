import copy
import unittest
from multimetric import fixture
from multimetric_diversity import load_extra,validate_extra,run

class DiversityTests(unittest.TestCase):
    def test_expansion(self):
        original,_=fixture()
        added,digest=load_extra(original)
        self.assertEqual(sum(map(len,added.values())),76)
        self.assertEqual(len(digest),64)
        self.assertEqual(load_extra(original),(added,digest))
        for split in ("train","validation","evaluation"):
            bad=copy.deepcopy(added)
            bad["budget"][0]["question"]=original["scopes"]["budget"][split][0]["question"].upper()+"!"
            with self.assertRaises(ValueError):
                validate_extra({"schema":"financeos-multimetric-diversity-fixture-v1","added":bad},original)
        bad=copy.deepcopy(added)
        bad["goal"][0]["expected"]=["budget-net"]
        with self.assertRaises(ValueError):
            validate_extra({"schema":"financeos-multimetric-diversity-fixture-v1","added":bad},original)

    def test_matched_comparison(self):
        r=run()
        self.assertEqual(r["arms"]["original"]["trainingCount"],128)
        self.assertEqual(r["arms"]["expanded"]["trainingCount"],204)
        self.assertFalse(r["executionAuthorized"])
        for arm in r["arms"].values():
            for m in arm["raw"]["evaluation"].values():
                self.assertEqual(m["count"],76)
            for p in arm["policies"].values():
                self.assertEqual(p["source"],"validation-only")
                self.assertEqual(p["validation"]["count"],42)
                self.assertEqual(p["evaluation"]["count"],76)
                if not p["qualified"]:
                    self.assertEqual(p["evaluation"]["accepted"],0)
        a,b=r["arms"]["original"],r["arms"]["expanded"]
        for key in a["policies"]:
            identity=lambda p:[(x["scope"],x["question"],x["expected"]) for x in p["evaluationObservations"]]
            self.assertEqual(identity(a["policies"][key]),identity(b["policies"][key]))

if __name__=="__main__":
    unittest.main()
