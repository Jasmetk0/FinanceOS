"""Frozen Qwen encoder with a trained 15-class linear intent head.

Synthetic development comparison only. No generated tool calls, no execution.
"""
import argparse
import json
import math
from pathlib import Path
import subprocess
import time
import unicodedata

from finetune import sha, offline_environment
from structured_pilot import require_checkpoint
from pretrained_pilot import resource

ROOT=Path(__file__).resolve().parents[1]
SCHEMA="financeos-intent-classifier-v1"
COUNTS={"trainSmall":30,"trainExpanded":120,"validation":15,"evaluation":30}
SEED=42
STEPS=200
LR=0.03
WEIGHT_DECAY=0.01
ABSTAIN={"clarify","unsupported"}


def validate_fixture(raw):
    if not isinstance(raw,dict) or set(raw)!={"schema","labels",*COUNTS} or raw["schema"]!="financeos-intent-classifier-fixture-v1":
        raise ValueError("Invalid fixture")
    labels=raw["labels"]
    if not isinstance(labels,list) or len(labels)!=15 or not all(isinstance(s,str) and s for s in labels) or len(set(labels))!=15 or not ABSTAIN<=set(labels):
        raise ValueError("Invalid classes")
    seen=set()
    for split,count in COUNTS.items():
        rows=raw[split]
        if not isinstance(rows,list) or len(rows)!=count:
            raise ValueError("Invalid split count")
        for r in rows:
            if not isinstance(r,dict) or set(r)!={"question","label","baseline"} or not isinstance(r["question"],str) or not 1<=len(r["question"])<=300 or r["label"] not in labels or r["baseline"] not in labels:
                raise ValueError("Invalid fixture row")
        if any(sum(r["label"]==label for r in rows)!=count//15 for label in labels):
            raise ValueError("Unbalanced classes")
        if split=="trainSmall":
            continue
        for r in rows:
            key=" ".join(unicodedata.normalize("NFC",r["question"]).casefold().split())
            if key in seen:
                raise ValueError("Duplicate question")
            seen.add(key)
    if raw["trainExpanded"][:30]!=raw["trainSmall"]:
        raise ValueError("Small training set not preserved")
    return raw


def fixture():
    result=subprocess.run(["node",str(ROOT/"scripts/build-ai-intent-classifier.mjs")],
                          cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=60)
    if not result.stdout or len(result.stdout)>1024*1024:
        raise ValueError("Invalid fixture bytes")
    raw=validate_fixture(json.loads(result.stdout))
    manifest={split:{"count":len(raw[split]),"sha256":sha(json.dumps(raw[split],ensure_ascii=False,separators=(",",":")).encode())} for split in COUNTS}
    return raw,manifest


def metrics(rows,predicted,labels):
    if len(rows)!=len(predicted) or not rows or any(p not in labels for p in predicted):
        raise ValueError("Invalid predictions")
    confusion={label:{p:0 for p in labels} for label in labels}
    for r,p in zip(rows,predicted):
        confusion[r["label"]][p]+=1
    return {"count":len(rows),"exact":sum(r["label"]==p for r,p in zip(rows,predicted)),
            "wrongScope":sum(r["label"]!=p and p not in ABSTAIN for r,p in zip(rows,predicted)),
            "falseAbstention":sum(r["label"] not in ABSTAIN and p in ABSTAIN for r,p in zip(rows,predicted)),
            "missedAbstention":sum(r["label"] in ABSTAIN and p not in ABSTAIN for r,p in zip(rows,predicted)),
            "predictedCounts":{label:predicted.count(label) for label in labels},"confusion":confusion}


def encode_questions(backbone,tokenizer,rows):
    import torch
    import torch.nn.functional as F
    vectors=[]
    with torch.inference_mode():
        for r in rows:
            encoded=tokenizer(r["question"],return_tensors="pt",add_special_tokens=True,truncation=False)
            ids=encoded["input_ids"]
            if ids.ndim!=2 or ids.shape[0]!=1 or not 1<=ids.shape[1]<=256:
                raise ValueError("Question context overflow")
            hidden=backbone(input_ids=ids,attention_mask=encoded["attention_mask"],use_cache=False).last_hidden_state
            vector=F.normalize(hidden.float().mean(dim=1),p=2,dim=-1)
            if not torch.isfinite(vector).all() or vector.norm().item()<0.99:
                raise ValueError("Invalid frozen embedding")
            vectors.append(vector[0].clone())
    # Copy outside inference_mode so gradients through the head are supported.
    return torch.stack(vectors).clone()


def fit_head(train_x,train_y,validation_x,validation_y):
    import torch
    import torch.nn.functional as F
    torch.manual_seed(SEED)
    head=torch.nn.Linear(train_x.shape[1],15)
    optimizer=torch.optim.AdamW(head.parameters(),lr=LR,weight_decay=WEIGHT_DECAY)
    history=[]
    for step in range(STEPS+1):
        if step in (0,25,50,100,200):
            with torch.no_grad():
                history.append({"step":step,"trainLoss":float(F.cross_entropy(head(train_x),train_y)),
                                "validationLoss":float(F.cross_entropy(head(validation_x),validation_y))})
        if step==STEPS:
            break
        optimizer.zero_grad(set_to_none=True)
        loss=F.cross_entropy(head(train_x),train_y)
        if not torch.isfinite(loss):
            raise ValueError("Nonfinite training loss")
        loss.backward()
        optimizer.step()
    if any(not math.isfinite(r[k]) for r in history for k in ("trainLoss","validationLoss")):
        raise ValueError("Nonfinite diagnostic")
    return head.eval(),history


def predictions(head,x,labels):
    import torch
    with torch.no_grad():
        logits=head(x)
        if not torch.isfinite(logits).all():
            raise ValueError("Nonfinite classifier logits")
        values,ids=logits.topk(2,dim=-1)
        return [{"decision":labels[i[0]],"runnerUp":labels[i[1]],"margin":float(v[0]-v[1])} for i,v in zip(ids.tolist(),values.tolist())]


def run(model, *, fixture_loader=fixture, extra_evaluation=None, validation_policy=None):
    base,before,model_id,revision,digest=require_checkpoint(model,"qwen25")
    raw,manifest=fixture_loader()
    offline_environment()
    import torch
    import transformers
    from transformers import AutoModelForCausalLM,AutoTokenizer
    torch.set_num_threads(2)
    torch.manual_seed(SEED)
    tokenizer=AutoTokenizer.from_pretrained(str(base),local_files_only=True,trust_remote_code=False)
    model=AutoModelForCausalLM.from_pretrained(str(base),local_files_only=True,trust_remote_code=False,
                                             use_safetensors=True,dtype=torch.float32).eval()
    model.requires_grad_(False)
    backbone=model.model
    if any(p.requires_grad for p in backbone.parameters()):
        raise ValueError("Backbone not frozen")
    labels=raw["labels"]
    start=time.monotonic()
    # Evaluation embeddings are intentionally not computed until both heads
    # are fitted. Neither validation nor evaluation is used for optimizer steps.
    train=encode_questions(backbone,tokenizer,raw["trainExpanded"])
    val=encode_questions(backbone,tokenizer,raw["validation"])
    embedding_seconds=time.monotonic()-start
    y=lambda split:torch.tensor([labels.index(r["label"]) for r in raw[split]],dtype=torch.long)
    heads={}
    reports={}
    for name in ("trainSmall","trainExpanded"):
        count=COUNTS[name]
        start=time.monotonic()
        head,history=fit_head(train[:count],y(name),val,y("validation"))
        heads[name]=head
        vp=predictions(head,val,labels)
        reports[name]={"trainingCount":count,"headParameters":sum(p.numel() for p in head.parameters()),
                       "history":history,"trainingSeconds":round(time.monotonic()-start,3),
                       "validation":metrics(raw["validation"],[p["decision"] for p in vp],labels)}
    policies=None
    if validation_policy is not None:
        policies={name:validation_policy(raw["validation"],predictions(head,val,labels),labels) for name,head in heads.items()}
    start=time.monotonic()
    evaluation=encode_questions(backbone,tokenizer,raw["evaluation"])
    evaluation_seconds=time.monotonic()-start
    for name,head in heads.items():
        pred=predictions(head,evaluation,labels)
        reports[name]["evaluation"]=metrics(raw["evaluation"],[p["decision"] for p in pred],labels)
        reports[name]["observations"]=[{**r,**p} for r,p in zip(raw["evaluation"],pred)]
    additional=None
    if extra_evaluation is not None:
        challenge=extra_evaluation()
        start=time.monotonic()
        embedded=encode_questions(backbone,tokenizer,challenge)
        additional={"embeddingSeconds":round(time.monotonic()-start,3),
                    "baseline":metrics(challenge,[r["baseline"] for r in challenge],labels),"arms":{}}
        for name,head in heads.items():
            pred=predictions(head,embedded,labels)
            additional["arms"][name]={"evaluation":metrics(challenge,[p["decision"] for p in pred],labels),
                                      "observations":[{**r,**p} for r,p in zip(challenge,pred)]}
    if require_checkpoint(base,"qwen25")[1]!=before:
        raise ValueError("Checkpoint changed")
    return {"schema":SCHEMA,"model":model_id,"revision":revision,"weightsSha256":digest,"baseFilesUnchanged":True,
            "syntheticOnly":True,"labels":labels,"dataset":manifest,
            "configuration":{"objective":"cross-entropy","encoder":"frozen mean-pooled normalized last hidden state",
                             "seed":SEED,"steps":STEPS,"learningRate":LR,"weightDecay":WEIGHT_DECAY,
                             "device":"cpu","dtype":"float32","maxQuestionTokens":256},
            "versions":{"torch":torch.__version__,"transformers":transformers.__version__},
            "embeddingSeconds":round(embedding_seconds,3),"evaluationEmbeddingSeconds":round(evaluation_seconds,3),
            "peakProcessRssKiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if resource is not None else None,
            "baseline":metrics(raw["evaluation"],[r["baseline"] for r in raw["evaluation"]],labels),
            "arms":reports,**({"validationPolicies":policies} if policies is not None else {}),**({"additionalEvaluation":additional} if additional is not None else {}),"executionAuthorized":False,"deployable":False,"holdoutUsed":False,
            "limitations":["Same previously measured evaluation utterances; training-only expansion authored after prior experiment, not independent holdout.",
                           "Frozen encoder and trained linear head; no Qwen weight changes or production integration.",
                           "One seed, fixed steps, uncalibrated margins; no selection on validation or evaluation.",
                           "Wrong routing remains possible. No private inputs, tools or execution."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    print(json.dumps(run(args.model),ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
