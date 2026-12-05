import json
import importlib.util
import unittest
from types import SimpleNamespace

from intent_candidate_ranking import shared_prefix, rank_scores, score_candidates
from intent_routing_pilot import MARKER


def scores():
    return [{"id":str(i),"sumLogProbability":-float(i+1)*2,
             "meanLogProbability":-float(i+1),"tokenCount":2} for i in range(15)]


class CandidateRankingTests(unittest.TestCase):
    def test_prefix_divergence(self):
        self.assertEqual(shared_prefix([[1,2,3],[1,2,4,5]]),2)
        self.assertEqual(shared_prefix([[1],[1,2]]),1)
        self.assertEqual(shared_prefix([[1],[2]]),0)
        with self.assertRaises(ValueError):
            shared_prefix([])

    def test_mean_ranking_and_ties(self):
        items=scores()
        items[1].update(sumLogProbability=-1.5,meanLogProbability=-0.75)
        items[0].update(sumLogProbability=-1.0,meanLogProbability=-1.0,tokenCount=1)
        result=rank_scores(items)
        self.assertEqual(result["decision"],"1")
        self.assertAlmostEqual(result["margin"],0.25)
        self.assertEqual(rank_scores(list(reversed(items))),result)
        items[0].update(sumLogProbability=-0.75,meanLogProbability=-0.75)
        self.assertIsNone(rank_scores(items)["decision"])

    def test_invalid_scores(self):
        for patch in ({"tokenCount":0},{"id":"1"},{"meanLogProbability":float("nan")},
                      {"sumLogProbability":1.0},{"meanLogProbability":-4.0}):
            items=scores()
            items[0].update(patch)
            with self.assertRaises(ValueError):
                rank_scores(items)
        with self.assertRaises(ValueError):
            rank_scores(scores()[:-1])

    @unittest.skipUnless(importlib.util.find_spec("torch") is not None, "Requires isolated training runtime")
    def test_teacher_forcing_uses_correct_shift_and_suffix(self):
        import torch
        allowed=["topic-"+str(i) for i in range(15)]
        class Tokenizer:
            def apply_chat_template(self,messages,**kwargs):
                prefix=[1,2,3]
                if len(messages)==1:
                    return prefix
                answer=json.loads(messages[1]["content"])
                assert answer["summary"]==MARKER
                return prefix+[4,5,6+allowed.index(answer["evidenceIds"][0]),21]
        class Runtime:
            def __init__(self):
                self.calls=0
            def __call__(self,input_ids,attention_mask,use_cache,logits_to_keep):
                self.calls+=1
                assert not use_cache
                assert logits_to_keep==3
                assert input_ids.shape==(1,7)
                logits=torch.zeros((1,3,32))
                # Position 4 predicts the class, position 5 predicts EOS.
                logits[0,0,6+7]=12
                logits[0,1,21]=12
                # Last logit predicts no target and must be ignored.
                logits[0,2,0]=30
                return SimpleNamespace(logits=logits)
        runtime=Runtime()
        row={"messages":[{"role":"user","content":"question"}]}
        result=score_candidates(runtime,Tokenizer(),row,{"allowedIds":allowed})["candidateRanking"]
        self.assertEqual(runtime.calls,15)
        self.assertEqual(result["decision"],allowed[7])
        self.assertEqual(result["sharedPrefixTokens"],5)
        self.assertEqual(result["scores"][0]["tokenCount"],2)
        self.assertGreater(result["margin"],0)


if __name__=="__main__":
    unittest.main()
