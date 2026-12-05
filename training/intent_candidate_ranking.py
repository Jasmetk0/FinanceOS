"""Constrained candidate scoring of the same intent adapter as #247.

The model ranks fixed candidate answers rather than inventing a tool call.
Development-only, no execution authorization and no calibrated confidence.
"""
import argparse
import json
import math
import time

from finetune import encode_example
from evidence_transfer_pilot import run_experiment
from intent_routing_pilot import corpus, summarize, MARKER

SCHEMA="financeos-intent-candidate-ranking-v1"
CONTEXT_LIMIT=768


def shared_prefix(sequences):
    if not sequences or not all(isinstance(s,list) and s for s in sequences):
        raise ValueError("Missing candidate tokens")
    i=0
    while i<min(map(len,sequences)) and all(s[i]==sequences[0][i] for s in sequences):
        i+=1
    return i


def rank_scores(scores):
    if not isinstance(scores,list) or len(scores)!=15:
        raise ValueError("Expected 15 scores")
    ids=set()
    for row in scores:
        if set(row)!={"id","meanLogProbability","sumLogProbability","tokenCount"} or not isinstance(row["id"],str) or row["id"] in ids:
            raise ValueError("Invalid candidate")
        ids.add(row["id"])
        n=row["tokenCount"]
        total,mean=row["sumLogProbability"],row["meanLogProbability"]
        if type(n) is not int or n<1 or not all(isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and v<=1e-6 for v in (total,mean)):
            raise ValueError("Invalid score")
        if not math.isclose(mean,total/n,rel_tol=1e-9,abs_tol=1e-9):
            raise ValueError("Inconsistent score")
    ranked=sorted(scores,key=lambda r:(-r["meanLogProbability"],r["id"]))
    margin=ranked[0]["meanLogProbability"]-ranked[1]["meanLogProbability"]
    # Fixed tie tolerance only; no threshold chosen on evaluation outcomes.
    return {"decision":ranked[0]["id"] if margin>1e-8 else None,
            "margin":margin,"scores":ranked}


def score_candidates(runtime,tokenizer,row,info):
    import torch
    start=time.monotonic()
    allowed=info["allowedIds"]
    if len(allowed)!=15 or len(set(allowed))!=15:
        raise ValueError("Wrong candidate set")
    encoded=[]
    for label in allowed:
        answer=json.dumps({"summary":MARKER,"evidenceIds":[label]},ensure_ascii=False,separators=(",",":"))
        candidate={"messages":[row["messages"][0],{"role":"assistant","content":answer}]}
        tokens,labels=encode_example(tokenizer,candidate,CONTEXT_LIMIT)
        encoded.append((tokens,labels))
    prefix=shared_prefix([tokens for tokens,_ in encoded])
    if prefix<1 or any(prefix<len([x for x in labels if x==-100]) or prefix>=len(tokens) for tokens,labels in encoded):
        raise ValueError("Invalid candidate divergence")
    scores=[]
    # Teacher-forced conditional probability of each distinguishing suffix.
    # No generated tool calls; no truncation; equal prompt for all candidates.
    # Qwen2 supports logits_to_keep in the pinned Transformers runtime.
    with torch.inference_mode():
        for label,(tokens,_) in zip(allowed,encoded):
            ids=torch.tensor([tokens],dtype=torch.long)
            count=len(tokens)-prefix
            output=runtime(input_ids=ids,attention_mask=torch.ones_like(ids),
                           use_cache=False,logits_to_keep=count+1)
            logits=output.logits
            if logits.ndim!=3 or logits.shape[0]!=1 or logits.shape[1]!=count+1:
                raise ValueError("Unexpected suffix logits")
            targets=ids[:,prefix:]
            log_probs=torch.nn.functional.log_softmax(logits[:,:-1,:].float(),dim=-1)
            total=float(log_probs.gather(-1,targets.unsqueeze(-1)).sum().item())
            scores.append({"id":label,"sumLogProbability":total,"meanLogProbability":total/count,"tokenCount":count})
            del output,logits,log_probs
    return {"candidateRanking":{**rank_scores(scores),"sharedPrefixTokens":prefix,
                                "latencyMs":round((time.monotonic()-start)*1000,3)}}


def summarize_ranking(result):
    result=summarize(result)
    rows=result["observations"]
    def stats(mode):
        choices=[(r["family"],r[mode]["candidateRanking"]["decision"]) for r in rows]
        return {"count":len(choices),"exact":sum(e==d for e,d in choices),
                "ties":sum(d is None for _,d in choices),
                "wrongScope":sum(e!=d and d not in (None,"clarify","unsupported") for e,d in choices),
                "falseAbstention":sum(e not in ("clarify","unsupported") and d in ("clarify","unsupported") for e,d in choices),
                "missedAbstention":sum(e in ("clarify","unsupported") and d not in (None,"clarify","unsupported") for e,d in choices),
                "meanLatencyMs":sum(r[mode]["candidateRanking"]["latencyMs"] for r in rows)/len(rows)}
    result["candidateTotals"]={mode:stats(mode) for mode in ("base","adapter")}
    result["candidateMethod"]="mean conditional log probability of distinguishing answer suffix including closing syntax and EOS/template suffix"
    result["executionAuthorized"]=False
    result["limitations"]=[
        "Same training fixture, settings and evaluation utterances as #247; retrospective comparison, not independent holdout.",
        "Same freshly trained adapter and same prompt for greedy decoding and candidate scoring within each pair.",
        "Mean suffix log probability includes tokenization and suffix-length effects; margins are not calibrated confidence.",
        "Closed-set ranking can still choose an incorrect topic or miss an abstention; no automatic execution or deployment."
    ]
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--output",required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    result=run_experiment(args.model,args.output,"qwen25",corpus_fn=corpus,schema=SCHEMA,
                          context_limit=CONTEXT_LIMIT,additional_diagnostics=score_candidates)
    print(json.dumps(summarize_ranking(result),ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
