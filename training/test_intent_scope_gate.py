import importlib.util
import unittest
from intent_scope_gate import gate_label,combine,evaluate,fit_gate,GATE_LABELS

LABELS=["scope-"+str(i) for i in range(13)]+["clarify","unsupported"]

class ScopeGateTests(unittest.TestCase):
    def test_gate_only_vetoes(self):
        r={"decision":"scope-0","margin":2}
        self.assertEqual(combine(r,"supported",0.75,True),("scope-0","scope-proposal"))
        self.assertEqual(combine(r,"unsupported",0.75,True),("unsupported","gate-veto"))
        self.assertEqual(combine(r,"clarify",0.75,False),("clarify","gate-veto"))
        self.assertEqual(combine(r,"supported",None,True),("clarify","margin-rejection"))
        self.assertEqual(combine({"decision":"clarify"},"supported",0.75,True),("clarify","router-abstention"))
        with self.assertRaises(ValueError):
            combine(r,"scope-1",0.75,True)

    def test_selective_metrics(self):
        rows=[{"label":"scope-0"},{"label":"unsupported"},{"label":"clarify"}]
        routes=[{"decision":"scope-0","margin":2},{"decision":"scope-1","margin":2},{"decision":"scope-2","margin":0.1}]
        gates=[{"decision":"supported"},{"decision":"unsupported"},{"decision":"supported"}]
        report=evaluate(rows,routes,gates,0.75,LABELS)
        self.assertEqual(report["policies"]["raw"]["missedAbstention"],2)
        self.assertEqual(report["policies"]["margin"]["missedAbstention"],1)
        self.assertEqual(report["policies"]["gateOnly"]["missedAbstention"],1)
        self.assertEqual(report["policies"]["combined"]["missedAbstention"],0)
        self.assertEqual(report["policies"]["combined"]["acceptedPrecision"],1)
        self.assertEqual(report["gate"]["exact"],2)
        self.assertEqual(gate_label("scope-0"),"supported")

    @unittest.skipUnless(importlib.util.find_spec("torch") is not None,"Requires isolated training runtime")
    def test_weighted_head(self):
        import torch
        x=torch.tensor([[1.,0.,0.]]*6+[[0.,1.,0.],[0.,0.,1.]])
        y=torch.tensor([0]*6+[1,2])
        head,history,weights=fit_gate(x,y,x,y)
        self.assertGreater(weights[1],weights[0])
        self.assertEqual(weights[1],weights[2])
        self.assertLess(history[-1]["weightedTrainLoss"],history[0]["weightedTrainLoss"])
        self.assertEqual(head(x).argmax(dim=-1).tolist(),y.tolist())
        with self.assertRaises(ValueError):
            fit_gate(x[:6],y[:6],x,y)

if __name__=="__main__":
    unittest.main()
