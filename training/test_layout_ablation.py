import json
import unittest
import layout_ablation as pilot
from evidence_transfer_pilot import diagnostics


class LayoutAblationTests(unittest.TestCase):
    def test_only_training_layout_differs(self):
        a,ar,am=pilot.corpus("single-layout")
        b,br,bm=pilot.corpus("mixed-layout")
        self.assertEqual([a[k]["count"] for k in ("train","validation","evaluation")],[32,8,16])
        self.assertEqual(a["validation"],b["validation"])
        self.assertEqual(a["evaluation"],b["evaluation"])
        self.assertNotEqual(a["train"]["sha256"],b["train"]["sha256"])
        self.assertEqual(am,bm)
        self.assertEqual([r["messages"][1] for r in ar["train"]],[r["messages"][1] for r in br["train"]])
        self.assertEqual(sum(a!=b for a,b in zip(ar["train"],br["train"])),16)
        self.assertEqual(a,pilot.corpus("single-layout")[0])
        ids=[{x for item in am[k] for x in item["allowedIds"]} for k in ("train","validation","evaluation")]
        self.assertFalse(ids[0]&ids[1] or ids[0]&ids[2] or ids[1]&ids[2])
        for r,m in zip(ar["evaluation"],am["evaluation"]):
            self.assertIn("Záznamy:",r["messages"][0]["content"])
            expected=json.loads(r["messages"][1]["content"])
            self.assertTrue(diagnostics({"stopped":True,"content":json.dumps(expected)},expected,m)["exactExpected"])

    def test_counterfactual_pair_invariance_requires_both(self):
        _,rows,meta=pilot.corpus("mixed-layout")
        observations=[]
        for r,m in zip(rows["evaluation"],meta["evaluation"]):
            expected=json.loads(r["messages"][1]["content"])
            good=diagnostics({"stopped":True,"content":json.dumps(expected)},expected,m)
            bad=diagnostics({"stopped":True,"content":"invalid"},expected,m)
            observations.append({**m,"base":bad,"adapter":good})
        rows,meta=rows["evaluation"],meta["evaluation"]
        for i in range(0,16,2):
            self.assertEqual(meta[i]["pairId"],meta[i+1]["pairId"])
            self.assertFalse(set(meta[i]["allowedIds"])&set(meta[i+1]["allowedIds"]))
            a,b=(json.loads(rows["evaluation"][j]["messages"][1]["content"]) for j in (i,i+1))
            self.assertEqual(a["summary"],b["summary"])
        self.assertEqual(pilot.paired_totals(observations)["adapter"]["bothExact"],8)
        observations[1]["adapter"]={**observations[1]["adapter"],"exactExpected":False}
        self.assertEqual(pilot.paired_totals(observations)["adapter"]["bothExact"],7)
        observations[1]["pairId"]="wrong"
        with self.assertRaises(ValueError):
            pilot.paired_totals(observations)


if __name__=="__main__":
    unittest.main()
