import unittest
from classical_intent import TextClassifier,features,normalized_vector,run,METHODS

class ClassicalIntentTests(unittest.TestCase):
    def test_features(self):
        self.assertEqual(features("ÚČET!"),features("ucet"))
        self.assertIn("b:stav uctu",features("Stav účtu"))
        self.assertIn("c:uct",features("účtu"))
        self.assertEqual(normalized_vector({}),{})
        self.assertAlmostEqual(normalized_vector({"x":3,"y":4})["x"],0.6)

    def test_classifiers_and_unknown(self):
        rows=[{"question":"dividendy výplata","label":"income"},
              {"question":"dividendy příjem","label":"income"},
              {"question":"výdaje rozpočet","label":"budget"},
              {"question":"rozpočet útrata","label":"budget"},
              {"question":"co tím myslíš","label":"clarify"}]
        for method in METHODS:
            c=TextClassifier(rows,["income","budget","clarify"],method)
            self.assertEqual(c.predict("dividendy")["decision"],"income")
            self.assertEqual(c.predict("rozpočet")["decision"],"budget")
            p=c.predict("ЖЖЖ")
            self.assertEqual(p["decision"],"clarify")
            self.assertTrue(p["tieOrUnknown"])
            self.assertEqual(p["knownFeatures"],0)
            self.assertEqual(c.predict("dividendy"),c.predict("dividendy"))
        with self.assertRaises(ValueError):
            TextClassifier(rows,["income","budget","clarify","missing"],"centroid")

    def test_full_fixed_fixture(self):
        report=run()
        self.assertEqual(set(report["arms"]),set(METHODS))
        self.assertFalse(report["executionAuthorized"])
        for arm in report["arms"].values():
            self.assertGreater(arm["routerVocabulary"],0)
            for split,count in (("validation",15),("retrospective",30),("challenge",60)):
                r=arm["reports"][split]
                self.assertEqual(len(r["observations"]),count)
                self.assertEqual(set(r["policies"]),{"raw","gateOnly"})
                self.assertLessEqual(r["policies"]["gateOnly"]["accepted"],r["policies"]["raw"]["accepted"])
                self.assertEqual(r["routerLatency"]["count"],count)
                for obs in r["observations"]:
                    if obs["gateOnly"] not in ("clarify","unsupported"):
                        self.assertEqual(obs["gateOnly"],obs["raw"])

if __name__=="__main__":
    unittest.main()
