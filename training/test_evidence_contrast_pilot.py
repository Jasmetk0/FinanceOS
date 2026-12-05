import json
import re
import unittest
import evidence_contrast_pilot as pilot
from evidence_transfer_pilot import diagnostics


class EvidenceContrastTests(unittest.TestCase):
    def test_matched_arms_change_only_redundant_state_markers(self):
        a,ar,am=pilot.corpus("plain")
        b,br,bm=pilot.corpus("explicit-status")
        self.assertEqual([a[k]["count"] for k in ("train","validation","evaluation")],[48,8,16])
        self.assertEqual(a["validation"],b["validation"])
        self.assertEqual(a["evaluation"],b["evaluation"])
        self.assertNotEqual(a["train"]["sha256"],b["train"]["sha256"])
        self.assertEqual(am,bm)
        for plain,explicit in zip(ar["train"],br["train"]):
            self.assertEqual(plain["messages"][1],explicit["messages"][1])
            self.assertEqual(plain["messages"][0]["content"],re.sub(r" \| stav=(?:nedoloženo|doloženo)","",explicit["messages"][0]["content"]))
        ids=[{x for item in am[k] for x in item["allowedIds"]} for k in pilot.SPLITS]
        self.assertFalse(ids[0]&ids[1] or ids[0]&ids[2] or ids[1]&ids[2])

    def test_known_missing_contrast_and_paired_diagnostics(self):
        _,rows,meta=pilot.corpus("explicit-status")
        observations=[]
        for row,m in zip(rows["evaluation"],meta["evaluation"]):
            expected=json.loads(row["messages"][1]["content"])
            good=diagnostics({"stopped":True,"content":json.dumps(expected)},expected,m)
            self.assertTrue(good["exactExpected"])
            observations.append({**m,"base":good,"adapter":good})
            if m["missingValue"]:
                self.assertEqual(m["expectedNumbers"],[])
                self.assertEqual(len(expected["evidenceIds"]),2)
        self.assertEqual(pilot.contrast_totals(observations)["adapter"],{"missingExact":2,"knownExact":2,"missingNumeric":2,"missingEvidence":2})
        next(r for r in observations if r["missingValue"])["adapter"]={"exactExpected":False,"numericMatch":False,"exactEvidence":False}
        self.assertEqual(pilot.contrast_totals(observations)["adapter"]["missingExact"],1)


if __name__=="__main__":
    unittest.main()
