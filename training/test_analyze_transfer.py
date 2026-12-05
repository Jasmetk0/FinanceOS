import copy
import json
import tempfile
import unittest
from pathlib import Path
import analyze_transfer as analysis
import evidence_transfer_pilot as pilot


def fixture(checkpoint):
    model,revision,digest=analysis.CHECKPOINTS[checkpoint]
    manifest,rows,meta=pilot.corpus()
    observations=[]
    for i,(r,m) in enumerate(zip(rows["evaluation"],meta["evaluation"])):
        expected=json.loads(r["messages"][1]["content"])
        answers={"base":{"content":"invalid","stopped":True,"latencyMs":1},
                 "adapter":{"content":json.dumps(expected,ensure_ascii=False),"stopped":True,"latencyMs":2}}
        for value in answers.values():
            value.update(pilot.diagnostics(value,expected,m))
        observations.append({"id":f"transfer-{i+1}","prompt":r["messages"][0]["content"],"expected":expected,**m,**answers})
    return {"schema":pilot.SCHEMA,"model":model,"revision":revision,"weightsSha256":digest,"dataset":manifest,
            "syntheticOnly":True,"reviewedCorpus":False,"baseFilesUnchanged":True,"adapterReloaded":True,
            "semanticQualityMeasured":False,"holdoutUsed":False,"deployable":False,
            "configuration":{"device":"cpu","method":"lora","dtype":"float32","epochs":3,"rank":8,"learningRate":0.001,
                             "seed":42,"contextLimit":512,"targetModules":["q_proj","v_proj"],"quantization":None},
            "trainableParameters":100,"totalParameters":1000,"validationLossBefore":2.0,
            "trainingSeconds":5.0,"peakProcessRssKiB":1024,
            "epochs":[{"epoch":i,"trainLoss":1.0,"validationLoss":0.5} for i in range(1,4)],
            "versions":{"torch":"fixture","transformers":"fixture","peft":"fixture"},
            "observations":observations,"totals":analysis.totals(observations),"limitations":[]}


class TransferAnalysisTests(unittest.TestCase):
    def test_exact_outputs_are_not_automatic_semantic_passes(self):
        smol,qwen=fixture("smollm2"),fixture("qwen25")
        result=analysis.compare(smol,qwen)
        self.assertFalse(result["complete"])
        self.assertIsNone(result["selection"])
        for r in result["runs"]:
            self.assertEqual(r["overall"]["lexical"]["adapter"]["exactExpected"],16)
            self.assertEqual(r["overall"]["semantic"]["adapter"]["pending"],16)
            self.assertIsNone(r["overall"]["semantic"]["adapter"]["passRatePct"])
            self.assertEqual(len(r["needsReview"]),32)
            self.assertEqual(r["families"]["missing"]["count"],4)

    def test_manual_review_pairing_and_binding(self):
        smol,qwen=fixture("smollm2"),fixture("qwen25")
        def reviewed(report):
            result=analysis.template(report)
            for c in result["cases"]:
                if c["mode"]=="base":
                    c.update(verdict="technical-failure",note="Invalid JSON.")
                else:
                    c["verdict"]="pass"
            return result
        r1,r2=reviewed(smol),reviewed(qwen)
        result=analysis.compare(smol,qwen,r1,r2)
        self.assertTrue(result["complete"])
        self.assertFalse(result["deployable"])
        self.assertEqual(result["runs"][0]["overall"]["paired"]["improved"],16)
        self.assertEqual(result["runs"][0]["families"]["missing"]["semantic"]["adapter"]["passRatePct"],100)
        with self.assertRaises(ValueError):
            analysis.compare(smol,qwen,r2,r1)
        r1["cases"][0].update(verdict="pass",note="")
        with self.assertRaises(ValueError):
            analysis.compare(smol,qwen,r1,r2)

    def test_forged_metrics_and_changed_cases_rejected(self):
        raw=fixture("smollm2")
        for change in ("metric","total","prompt","config"):
            bad=copy.deepcopy(raw)
            if change=="metric":bad["observations"][0]["adapter"]["numericMatch"]=False
            elif change=="total":bad["totals"]["adapter"]["exactExpected"]=15
            elif change=="prompt":bad["observations"][0]["prompt"]="changed"
            else:bad["configuration"]["rank"]=16
            with self.assertRaises(ValueError):
                analysis.checked_report(bad,"smollm2")
        with self.assertRaises(ValueError):
            analysis.checked_report(raw,"qwen25")

    def test_bounded_strict_json(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"report.json"
            for bad in (b'{"x":1,"x":2}',b'{"x":NaN}',b'x'*(analysis.MAX_BYTES+1)):
                p.write_bytes(bad)
                with self.assertRaises(ValueError):
                    analysis.read(p)


if __name__=="__main__":
    unittest.main()
