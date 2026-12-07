import json
import unittest
import evidence_transfer_pilot as pilot


class EvidenceTransferTests(unittest.TestCase):
    def test_splits_and_evidence_ids_are_disjoint(self):
        manifest, rows, meta = pilot.corpus()
        self.assertEqual([manifest[k]["count"] for k in ("train","validation","evaluation")],[32,8,16])
        self.assertEqual(manifest,pilot.corpus()[0])
        prompts=[{r["messages"][0]["content"] for r in rows[k]} for k in pilot.SPLITS]
        self.assertEqual(len(set.union(*prompts)),56)
        ids=[{x for item in meta[k] for x in item["allowedIds"]} for k in pilot.SPLITS]
        self.assertFalse(ids[0]&ids[1] or ids[0]&ids[2] or ids[1]&ids[2])
        for split in pilot.SPLITS:
            for row, info in zip(rows[split],meta[split]):
                prompt=row["messages"][0]["content"]
                expected=json.loads(row["messages"][1]["content"])
                self.assertEqual(len(set(info["allowedIds"])),3)
                self.assertTrue(set(expected["evidenceIds"])<=set(info["allowedIds"]))
                self.assertTrue(all(x in prompt for x in info["allowedIds"]))
                self.assertEqual(pilot.diagnostics({"stopped":True,"content":json.dumps(expected)},expected,info),
                                 {"validFormat":True,"exactEvidence":True,"numericMatch":True,"exactExpected":True})
                self.assertEqual("Dotaz klienta:" in prompt, split=="evaluation")

    def test_distinct_lexical_and_evidence_checks(self):
        expected={"summary":"Hodnota 1234 Kč, výsledek -85 Kč.","evidenceIds":["a","b"]}
        meta={"allowedIds":["a","b","c"],"expectedNumbers":[1234,-85]}
        def check(value,stopped=True):
            return pilot.diagnostics({"content":json.dumps(value),"stopped":stopped},expected,meta)
        self.assertTrue(check({**expected,"evidenceIds":["b","a"]})["exactExpected"])
        self.assertTrue(check({**expected,"summary":"Hodnota 1 234 Kč, výsledek −85 Kč."})["numericMatch"])
        self.assertFalse(check({**expected,"summary":"Hodnota 1234 Kč, výsledek 85 Kč."})["numericMatch"])
        self.assertFalse(check({**expected,"summary":"Hodnota 1234 Kč, výsledek -85 Kč, vklad 9 Kč."})["numericMatch"])
        result=check({**expected,"evidenceIds":["a","c"]})
        self.assertTrue(result["validFormat"])
        self.assertFalse(result["exactEvidence"])
        self.assertFalse(result["exactExpected"])
        for ids in (["a","a"],["a","unknown"],[],[3]):
            self.assertFalse(check({**expected,"evidenceIds":ids})["validFormat"])
        self.assertFalse(check(expected,False)["validFormat"])


if __name__=="__main__":
    unittest.main()
