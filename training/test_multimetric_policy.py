import unittest
from multimetric_policy import select,fit_policy,run,POLICIES

LABELS=["a","b"]
def row(expected,baseline,centroid,bayes):
    return {"labels":LABELS,"expected":expected,"baseline":baseline,
            "scores":{"centroid":dict(zip(LABELS,centroid)),"naive-bayes":dict(zip(LABELS,bayes))}}

class MultiMetricPolicyTests(unittest.TestCase):
    def test_strict_threshold_and_rule_agreement(self):
        r=row(["a","b"],["a","b"],[0.2,0.1],[0.2,0.05])
        self.assertEqual(select(r,LABELS,"centroid",{"centroid":0.1}),["a"])
        self.assertEqual(select(r,LABELS,"agreement",{"centroid":0.05,"naive-bayes":0.025}),["a","b"])
        self.assertEqual(select(r,LABELS,"rule-agreement",{"centroid":0.05,"naive-bayes":0.05}),[])
        self.assertEqual(select(r,LABELS,"centroid",None),[])
        with self.assertRaises(ValueError):
            select(r,LABELS,"centroid",{"centroid":0.123})
        r["scores"]["centroid"]["a"]=float("nan")
        with self.assertRaises(ValueError):
            select(r,LABELS,"centroid",{"centroid":0})

    def test_validation_selection(self):
        rows=[row(["a"],["a"],[0.2,-0.1],[0.2,-0.1]) for _ in range(34)]
        rows.extend(row([],[],[0.05,-0.1],[0.05,-0.1]) for _ in range(8))
        p=fit_policy(rows,"centroid")
        self.assertTrue(p["qualified"])
        self.assertEqual(p["thresholds"],{"centroid":0.15})
        self.assertEqual(p["validation"]["accepted"],34)
        self.assertEqual(p["validation"]["missedEmpty"],0)
        self.assertFalse(p["executionAuthorized"])

    def test_reject_all_if_no_qualifying_policy(self):
        rows=[row(["a"],["a"],[0.2,-0.1],[0.2,-0.1]) for _ in range(34)]
        rows.extend(row([],[],[0.4,-0.1],[0.4,-0.1]) for _ in range(8))
        p=fit_policy(rows,"centroid")
        self.assertFalse(p["qualified"])
        self.assertIsNone(p["thresholds"])
        self.assertEqual(p["validation"]["accepted"],0)
        self.assertIsNone(p["validation"]["acceptedPrecision"])
        with self.assertRaises(ValueError):
            fit_policy(rows[:-1],"centroid")

    def test_full_fixed_experiment(self):
        report=run()
        self.assertFalse(report["executionAuthorized"])
        self.assertEqual(set(report["policies"]),set(POLICIES))
        for p in report["policies"].values():
            self.assertEqual(p["validation"]["count"],42)
            self.assertEqual(p["evaluation"]["count"],76)
            self.assertEqual(len(p["evaluationObservations"]),76)
            if p["qualified"]:
                self.assertGreaterEqual(p["validation"]["accepted"],8)
                self.assertGreaterEqual(p["validation"]["acceptedPrecision"],0.8)
                self.assertEqual(p["validation"]["missedEmpty"],0)
            else:
                self.assertEqual(p["evaluation"]["accepted"],0)

if __name__=="__main__":
    unittest.main()
