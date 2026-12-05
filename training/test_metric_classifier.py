import copy
import unittest
from metric_classifier import fixture, validate, baseline, summarize, run

class MetricClassifierTests(unittest.TestCase):
    def test_fixture_and_duplicate_rejection(self):
        raw,digest=fixture()
        self.assertEqual(len(digest),64)
        self.assertEqual(fixture(),(raw,digest))
        changed=copy.deepcopy(raw)
        b=changed["scopes"]["budget"]
        b["evaluation"][0]["question"]=b["train"][0]["question"].upper()+"!"
        with self.assertRaises(ValueError):
            validate(changed)
        changed=copy.deepcopy(raw)
        changed["scopes"]["budget"]["evaluation"][0]["baseline"]=["goal-capital"]
        with self.assertRaises(ValueError):
            validate(changed)

    def test_single_metric_protocol(self):
        self.assertEqual(baseline({"baseline":["budget-net"]}),"budget-net")
        self.assertEqual(baseline({"baseline":[]}),"clarify")
        self.assertEqual(baseline({"baseline":["budget-net","budget-expenses"]}),"clarify")
        rows=[{"label":"budget-net"},{"label":"clarify"},{"label":"budget-expenses"}]
        labels=["budget-net","budget-expenses","clarify"]
        m=summarize(rows,["budget-net","budget-net","clarify"],labels)
        self.assertEqual(m["correctAccepted"],1)
        self.assertEqual(m["wrongAccepted"],1)
        self.assertEqual(m["missedClarification"],1)
        self.assertEqual(m["falseClarification"],1)
        self.assertEqual(m["acceptedPrecision"],0.5)

    def test_complete_training_and_scoped_predictions(self):
        report=run()
        self.assertFalse(report["valuesInModelInput"])
        self.assertFalse(report["executionAuthorized"])
        for method,m in report["totals"]["evaluation"].items():
            self.assertEqual(m["count"],52)
            self.assertLessEqual(m["exact"],52)
        for scope,data in report["scopes"].items():
            for obs in data["reports"]["evaluation"]["observations"]:
                for method in ("centroid","naive-bayes"):
                    self.assertIn(obs[method]["decision"],data["labels"])

if __name__=="__main__":
    unittest.main()
