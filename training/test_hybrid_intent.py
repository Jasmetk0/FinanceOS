import unittest
from hybrid_intent import consensus, paired, POLICIES

LABELS=["budget","portfolio","income","clarify","unsupported"]

class HybridIntentTests(unittest.TestCase):
    def test_unanimity_and_disagreement(self):
        self.assertEqual(consensus(["budget","budget"],LABELS),("budget","unanimous"))
        self.assertEqual(consensus(["budget","portfolio"],LABELS),("clarify","scope-disagreement"))
        self.assertEqual(consensus(["budget","budget","income"],LABELS,True),("budget","majority"))
        self.assertEqual(consensus(["budget","portfolio","income"],LABELS,True),("clarify","scope-disagreement"))

    def test_veto_overrides_majority(self):
        self.assertEqual(consensus(["budget","budget","unsupported"],LABELS,True),("unsupported","abstention-veto"))
        self.assertEqual(consensus(["budget","clarify","unsupported"],LABELS,True),("clarify","abstention-veto"))
        for bad in (["budget"],["budget","invalid"]):
            with self.assertRaises(ValueError):
                consensus(bad,LABELS)

    def test_matched_comparison_and_coverage(self):
        rows=[{"question":"Q1","label":"budget","baseline":"budget"},
              {"question":"Q2","label":"unsupported","baseline":"clarify"},
              {"question":"Q3","label":"portfolio","baseline":"portfolio"}]
        n=[{**r,"combined":d} for r,d in zip(rows,["budget","budget","portfolio"])]
        b=[{**r,"gateOnly":d} for r,d in zip(rows,["budget","unsupported","income"])]
        c=[{**r,"gateOnly":d} for r,d in zip(rows,["budget","budget","portfolio"])]
        result=paired(rows,n,b,c,LABELS)
        self.assertEqual(set(result["policies"]),set(POLICIES))
        self.assertEqual(result["policies"]["allConsensus"]["accepted"],1)
        self.assertEqual(result["policies"]["allConsensus"]["acceptedPrecision"],1)
        self.assertEqual(result["policies"]["majorityWithVeto"]["accepted"],2)
        self.assertEqual(result["policies"]["majorityWithVeto"]["missedAbstention"],0)
        self.assertEqual(result["policies"]["neuralCombined"]["missedAbstention"],1)
        with self.assertRaises(ValueError):
            paired(rows,n,b,c[::-1],LABELS)
        with self.assertRaises(ValueError):
            paired(rows,n,b,c[:-1],LABELS)

if __name__=="__main__":
    unittest.main()
