import copy
import unittest
from multimetric import fixture,validate,score,MultiMetric,run,POLICIES

class MultiMetricTests(unittest.TestCase):
    def test_exact_set_and_partial_errors(self):
        rows=[{"expected":["a","b"]},{"expected":[]},{"expected":["a"]},{"expected":["b"]}]
        m=score(rows,[["a"],["b"],["a"],[]])
        self.assertEqual(m["exactSet"],1)
        self.assertEqual(m["accepted"],3)
        self.assertEqual(m["exactAccepted"],1)
        self.assertEqual(m["extraIds"],1)
        self.assertEqual(m["missingIds"],2)
        self.assertEqual(m["missedEmpty"],1)
        self.assertEqual(m["falseEmpty"],1)
        self.assertEqual(m["microF1"],4/7)
        self.assertEqual(score([{"expected":[]}],[[]])["acceptedPrecision"],None)

    def test_fixture_duplicate_and_scope_rejection(self):
        raw,digest=fixture()
        self.assertEqual(len(digest),64)
        self.assertEqual(fixture(),(raw,digest))
        changed=copy.deepcopy(raw)
        b=changed["scopes"]["budget"]
        b["evaluation"][0]["question"]=b["train"][0]["question"].upper()+"!"
        with self.assertRaises(ValueError):
            validate(changed)
        changed=copy.deepcopy(raw)
        changed["scopes"]["budget"]["evaluation"][0]["expected"]=["goal-capital"]
        with self.assertRaises(ValueError):
            validate(changed)

    def test_unknown_text_abstains(self):
        rows=[{"question":"příjem","expected":["a"]},{"question":"výdaje","expected":["b"]},{"question":"nevím","expected":[]}]
        for method in ("centroid","naive-bayes"):
            model=MultiMetric(rows,["a","b"],method)
            self.assertEqual(model.predict("🦄"),[])

    def test_complete_comparison(self):
        report=run()
        self.assertFalse(report["valuesInModelInput"])
        self.assertFalse(report["executionAuthorized"])
        for p,m in report["totals"]["evaluation"].items():
            self.assertIn(p,POLICIES)
            self.assertEqual(m["count"],76)
            self.assertEqual(m["multiCount"],20)
            self.assertEqual(m["emptyCount"],12)
        for data in report["scopes"].values():
            for obs in data["reports"]["evaluation"]["observations"]:
                p=obs["predictions"]
                self.assertEqual(set(p["intersection"]),set(p["centroid"])&set(p["naive-bayes"]))

if __name__=="__main__":
    unittest.main()
