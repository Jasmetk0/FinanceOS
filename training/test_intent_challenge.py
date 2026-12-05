import copy
import unittest
from intent_challenge import load, validate_challenge, nearest_overlap, normalize

class IntentChallengeTests(unittest.TestCase):
    def test_fixed_inventory(self):
        original,manifest,rows,fingerprint=load()
        self.assertEqual(len(rows),60)
        self.assertEqual(len(fingerprint),64)
        self.assertEqual(manifest["trainExpanded"]["count"],120)
        raw={"schema":"financeos-intent-challenge-fixture-v1","original":original,"challenge":rows}
        self.assertEqual(validate_challenge(raw,original),rows)
        changed=copy.deepcopy(raw)
        changed["challenge"][0]["question"]=original["trainExpanded"][0]["question"].upper()+"!"
        with self.assertRaises(ValueError):
            validate_challenge(changed,original)
        changed=copy.deepcopy(raw)
        changed["original"]["trainSmall"][0]["question"]="Změněná otázka"
        with self.assertRaises(ValueError):
            validate_challenge(changed,original)

    def test_overlap_diagnostic(self):
        self.assertEqual(normalize("ČÍSLO,  ÚČTU!"),"cislo uctu")
        training=[{"question":"Hodnota účtu?"},{"question":"Hodnota účtu!"},{"question":"Výnos"}]
        result=nearest_overlap("hodnota uctu",training)
        self.assertEqual(result["trainingIndex"],0)
        self.assertEqual(result["similarity"],1)
        self.assertLess(nearest_overlap("Příjem",training)["similarity"],1)

if __name__=="__main__":
    unittest.main()
