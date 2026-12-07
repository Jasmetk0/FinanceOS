import importlib.util
import unittest
from intent_classifier import fixture, metrics, validate_fixture, fit_head, predictions

class IntentClassifierTests(unittest.TestCase):
    def test_metrics_and_confusion(self):
        rows=[{"label":"budget"},{"label":"clarify"},{"label":"unsupported"}]
        labels=["budget","clarify","unsupported"]
        m=metrics(rows,["clarify","budget","unsupported"],labels)
        self.assertEqual(m["exact"],1)
        self.assertEqual(m["wrongScope"],1)
        self.assertEqual(m["missedAbstention"],1)
        self.assertEqual(m["falseAbstention"],1)
        self.assertEqual(m["confusion"]["clarify"]["budget"],1)
        with self.assertRaises(ValueError):
            metrics(rows,["budget"],labels)

    def test_fixed_fixture(self):
        raw,manifest=fixture()
        self.assertEqual(manifest["trainExpanded"]["count"],120)
        self.assertEqual(raw["trainExpanded"][:30],raw["trainSmall"])
        raw["evaluation"][0]["question"]=raw["trainExpanded"][0]["question"]
        with self.assertRaises(ValueError):
            validate_fixture(raw)

    @unittest.skipUnless(importlib.util.find_spec("torch") is not None,"Requires isolated training runtime")
    def test_linear_head_learns_separable_classes(self):
        import torch
        x=torch.eye(15).repeat(2,1)
        y=torch.arange(15).repeat(2)
        head,history=fit_head(x,y,x[:15],y[:15])
        self.assertLess(history[-1]["trainLoss"],history[0]["trainLoss"])
        labels=[str(i) for i in range(15)]
        pred=predictions(head,x[:15],labels)
        self.assertEqual([p["decision"] for p in pred],labels)
        self.assertEqual(sum(p.numel() for p in head.parameters()),240)

if __name__=="__main__":
    unittest.main()
