"""Offline three-class gate before intent proposals; never authorizes tools."""
import argparse
import json
import math
import time

from finetune import offline_environment
from structured_pilot import require_checkpoint
from intent_challenge import load
from intent_classifier import encode_questions, fit_head, predictions, SEED, STEPS, LR, WEIGHT_DECAY, ABSTAIN
from intent_abstention import choose_validation_policy, apply_threshold
from pretrained_pilot import resource

SCHEMA="financeos-intent-scope-gate-v1"
GATE_LABELS=("supported","clarify","unsupported")


def gate_label(label):
    return label if label in ABSTAIN else "supported"


def combine(route,gate,threshold,use_margin):
    if gate not in GATE_LABELS:
        raise ValueError("Invalid gate decision")
    if route["decision"] in ABSTAIN:
        return route["decision"],"router-abstention"
    if gate!="supported":
        return gate,"gate-veto"
    if use_margin:
        return apply_threshold(route,threshold)
    return route["decision"],"scope-proposal"


def fit_gate(x,y,val_x,val_y):
    import torch
    import torch.nn.functional as F
    torch.manual_seed(SEED)
    head=torch.nn.Linear(x.shape[1],3)
    counts=torch.bincount(y,minlength=3)
    if (counts==0).any():
        raise ValueError("Missing gate class")
    weights=len(y)/(3*counts.float())
    opt=torch.optim.AdamW(head.parameters(),lr=LR,weight_decay=WEIGHT_DECAY)
    history=[]
    for step in range(STEPS+1):
        if step in (0,25,50,100,200):
            with torch.no_grad():
                history.append({"step":step,"weightedTrainLoss":float(F.cross_entropy(head(x),y,weight=weights)),
                                "validationLoss":float(F.cross_entropy(head(val_x),val_y))})
        if step==STEPS:
            break
        opt.zero_grad(set_to_none=True)
        loss=F.cross_entropy(head(x),y,weight=weights)
        if not torch.isfinite(loss):
            raise ValueError("Nonfinite gate loss")
        loss.backward()
        opt.step()
    if any(not math.isfinite(r[k]) for r in history for k in ("weightedTrainLoss","validationLoss")):
        raise ValueError("Nonfinite loss")
    return head.eval(),history,weights.tolist()


def evaluate(rows,routes,gates,threshold,labels):
    if not rows or len(rows)!=len(routes) or len(rows)!=len(gates):
        raise ValueError("Invalid paired rows")
    observations=[]
    confusion={k:{v:0 for v in GATE_LABELS} for k in GATE_LABELS}
    for row,r,g in zip(rows,routes,gates):
        if row["label"] not in labels or r["decision"] not in labels or g["decision"] not in GATE_LABELS:
            raise ValueError("Invalid label")
        expected=gate_label(row["label"])
        confusion[expected][g["decision"]]+=1
        gated,reason=combine(r,g["decision"],threshold,False)
        both,both_reason=combine(r,g["decision"],threshold,True)
        margin,margin_reason=apply_threshold(r,threshold)
        observations.append({**row,"router":r,"gate":g,
                             "raw":r["decision"],"margin":margin,"marginReason":margin_reason,
                             "gateOnly":gated,"gateReason":reason,"combined":both,"combinedReason":both_reason})
    def stats(key):
        accepted=[r for r in observations if r[key] not in ABSTAIN]
        correct=sum(r[key]==r["label"] for r in accepted)
        return {"count":len(rows),"accepted":len(accepted),"correctAccepted":correct,
                "wrongAccepted":len(accepted)-correct,"coverage":len(accepted)/len(rows),
                "acceptedPrecision":correct/len(accepted) if accepted else None,
                "exact":sum(r[key]==r["label"] for r in observations),
                "missedAbstention":sum(r["label"] in ABSTAIN for r in accepted),
                "falseAbstention":sum(r["label"] not in ABSTAIN and r[key] in ABSTAIN for r in observations)}
    return {"gate":{"confusion":confusion,"exact":sum(confusion[k][k] for k in GATE_LABELS),
                    "missedAbstention":sum(confusion[k]["supported"] for k in ABSTAIN),
                    "falseAbstention":sum(confusion["supported"][k] for k in ABSTAIN)},
            "policies":{k:stats(k) for k in ("raw","margin","gateOnly","combined")},
            "observations":observations}


def run(model, *, gate_training_loader=None):
    base,before,model_id,revision,digest=require_checkpoint(model,"qwen25")
    raw,manifest,challenge,fingerprint=load()
    offline_environment()
    import torch
    import transformers
    from transformers import AutoModelForCausalLM,AutoTokenizer
    torch.set_num_threads(2)
    torch.manual_seed(SEED)
    tokenizer=AutoTokenizer.from_pretrained(str(base),local_files_only=True,trust_remote_code=False)
    network=AutoModelForCausalLM.from_pretrained(str(base),local_files_only=True,trust_remote_code=False,
                                               use_safetensors=True,dtype=torch.float32).eval()
    network.requires_grad_(False)
    labels=raw["labels"]
    train=raw["trainExpanded"]
    val=raw["validation"]
    start=time.monotonic()
    tx=encode_questions(network.model,tokenizer,train)
    vx=encode_questions(network.model,tokenizer,val)
    def targets(rows,gate=False):
        return torch.tensor([(GATE_LABELS.index(gate_label(r["label"])) if gate else labels.index(r["label"])) for r in rows],dtype=torch.long)
    router,router_history=fit_head(tx,targets(train),vx,targets(val))
    gate,gate_history,weights=fit_gate(tx,targets(train,True),vx,targets(val,True))
    expanded_gate=None
    expansion_manifest=None
    if gate_training_loader is not None:
        extra,expansion_manifest=gate_training_loader(raw,challenge)
        ex=encode_questions(network.model,tokenizer,extra)
        expanded_gate,expanded_history,expanded_weights=fit_gate(torch.cat([tx,ex]),targets(train+extra,True),vx,targets(val,True))
    # Freeze the original validation-only margin policy before test embeddings.
    rp=predictions(router,vx,labels)
    policy=choose_validation_policy(val,rp,labels)
    threshold=policy["threshold"]
    reports={"validation":evaluate(val,rp,predictions(gate,vx,GATE_LABELS),threshold,labels)}
    expanded_reports=None
    if expanded_gate is not None:
        expanded_reports={"validation":evaluate(val,rp,predictions(expanded_gate,vx,GATE_LABELS),threshold,labels)}
    training_seconds=time.monotonic()-start
    for name,rows in (("retrospective",raw["evaluation"]),("challenge",challenge)):
        x=encode_questions(network.model,tokenizer,rows)
        route_predictions=predictions(router,x,labels)
        reports[name]=evaluate(rows,route_predictions,predictions(gate,x,GATE_LABELS),threshold,labels)
        if expanded_gate is not None:
            expanded_reports[name]=evaluate(rows,route_predictions,predictions(expanded_gate,x,GATE_LABELS),threshold,labels)
    if require_checkpoint(base,"qwen25")[1]!=before:
        raise ValueError("Checkpoint changed")
    return {"schema":SCHEMA,"model":model_id,"revision":revision,"weightsSha256":digest,"baseFilesUnchanged":True,
            "dataset":manifest,"challengeSha256":fingerprint,"labels":labels,"gateLabels":GATE_LABELS,
            "configuration":{"objective":"inverse-frequency weighted three-class cross-entropy","seed":SEED,
                             "steps":STEPS,"learningRate":LR,"weightDecay":WEIGHT_DECAY,"classWeights":weights,
                             "device":"cpu","dtype":"float32","gateDecision":"argmax without threshold tuning"},
            "routerHistory":router_history,"gateHistory":gate_history,"marginPolicy":policy,"reports":reports,
            **({"expandedGate":{"dataset":expansion_manifest,"history":expanded_history,"classWeights":expanded_weights,"reports":expanded_reports}} if expanded_gate is not None else {}),
            "trainingAndEmbeddingSeconds":round(training_seconds,3),"versions":{"torch":torch.__version__,"transformers":transformers.__version__},
            "peakProcessRssKiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if resource is not None else None,
            "syntheticOnly":True,"executionAuthorized":False,"deployable":False,"holdoutUsed":False,
            "limitations":["Same 120 training, 15 validation, 30 retrospective and 60 previously measured challenge questions.",
                           "Gate and router share frozen embeddings; not independent errors or independent holdout.",
                           "Only eight training examples per abstention class; inverse-frequency weighting does not add diversity.",
                           "Gate can veto, never create or change an accepted financial scope. Wrong proposals remain possible.",
                           "No runtime integration, private data, automatic tool access or calibrated confidence."]}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    print(json.dumps(run(args.model),ensure_ascii=False,indent=2,allow_nan=False))

if __name__=="__main__":
    main()
