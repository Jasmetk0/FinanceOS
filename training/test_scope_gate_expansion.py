import copy
import unittest
from intent_challenge import load
from scope_gate_expansion import load_extra,validate_extra

class ScopeGateExpansionTests(unittest.TestCase):
    def test_expansion_identity_and_counts(self):
        original,_,challenge,_=load()
        rows,manifest=load_extra(original,challenge)
        self.assertEqual(len(rows),48)
        self.assertEqual(manifest["expandedGateCount"],168)
        self.assertEqual(manifest["routerCount"],120)
        self.assertEqual(manifest["classCounts"],{"supported":104,"clarify":32,"unsupported":32})
        self.assertEqual(len(manifest["sha256"]),64)
        self.assertEqual(load_extra(original,challenge),(rows,manifest))

    def test_reject_leakage_and_invalid_class(self):
        original,_,challenge,_=load()
        rows,_=load_extra(original,challenge)
        raw={"schema":"financeos-scope-gate-training-v1","added":rows}
        for source in (original["trainExpanded"],original["validation"],original["evaluation"],challenge):
            changed=copy.deepcopy(raw)
            changed["added"][0]["question"]=source[0]["question"].upper()+"!"
            with self.assertRaises(ValueError):
                validate_extra(changed,original,challenge)
        changed=copy.deepcopy(raw)
        changed["added"][0]["label"]="supported"
        with self.assertRaises(ValueError):
            validate_extra(changed,original,challenge)

if __name__=="__main__":
    unittest.main()
