import unittest
from intent_abstention import apply_threshold, evaluate, choose_validation_policy

LABELS=["scope-"+str(i) for i in range(13)]+["clarify","unsupported"]

def examples():
    rows=[{"label":label} for label in LABELS]
    predictions=[{"decision":label,"runnerUp":LABELS[(i+1)%15],"margin":2.5} for i,label in enumerate(LABELS)]
    return rows,predictions

class IntentAbstentionTests(unittest.TestCase):
    def test_selects_maximum_coverage_with_zero_missed_abstentions(self):
        rows,p=examples()
        p[-1]={"decision":LABELS[0],"runnerUp":"unsupported","margin":0.5}
        selected=choose_validation_policy(rows,p,LABELS)
        self.assertTrue(selected["qualified"])
        self.assertEqual(selected["threshold"],2.0)
        self.assertEqual(selected["validation"]["accepted"],13)
        self.assertEqual(selected["validation"]["missedAbstention"],0)
        self.assertEqual(selected["validation"]["acceptedPrecision"],1)
        self.assertFalse(selected["executionAuthorized"])

    def test_reject_all_when_validation_has_no_eligible_policy(self):
        rows,p=examples()
        p[-1]={"decision":LABELS[0],"runnerUp":"unsupported","margin":9.0}
        selected=choose_validation_policy(rows,p,LABELS)
        self.assertFalse(selected["qualified"])
        self.assertIsNone(selected["threshold"])
        self.assertEqual(selected["validation"]["accepted"],0)
        self.assertIsNone(selected["validation"]["acceptedPrecision"])

    def test_preserve_abstention_and_reject_ties(self):
        self.assertEqual(apply_threshold({"decision":"unsupported","margin":0},None),("unsupported","model-abstention"))
        self.assertEqual(apply_threshold({"decision":LABELS[0],"margin":0},0),("clarify","margin-rejection"))
        self.assertEqual(apply_threshold({"decision":LABELS[0],"margin":1},0.75),(LABELS[0],"scope-proposal"))

    def test_evaluation_metrics_and_validation_errors(self):
        rows,p=examples()
        p[0]={"decision":LABELS[1],"runnerUp":LABELS[0],"margin":0.1}
        m,_=evaluate(rows,p,LABELS,0.25)
        self.assertEqual(m["accepted"],12)
        self.assertEqual(m["falseAbstention"],1)
        self.assertEqual(m["correctAccepted"],12)
        self.assertEqual(m["marginRejected"],1)
        self.assertEqual(m["modelAbstained"],2)
        with self.assertRaises(ValueError):
            choose_validation_policy(rows[:-1],p[:-1],LABELS)
        with self.assertRaises(ValueError):
            evaluate(rows,p,LABELS,0.123)
        p[0]["margin"]=float("nan")
        with self.assertRaises(ValueError):
            evaluate(rows,p,LABELS,0.25)

if __name__=="__main__":
    unittest.main()
