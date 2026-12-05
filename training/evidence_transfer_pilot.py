"""Controlled development pilot: unseen wording, evidence IDs and multi-fact answers.

No reviewed FinanceOS corpus or independent holdout; no release eligibility.
"""
import argparse
import contextlib
import json
from pathlib import Path
import re
import sys
import time
from types import SimpleNamespace

from finetune import fit_adapter, parse_rows, sha, offline_environment, hash_regular_file
from adapter_runtime import load_runtime, generate_case, prompt_tokens
from structured_pilot import require_checkpoint, unique_object, normalized
from pretrained_pilot import resource

SCHEMA = "financeos-evidence-transfer-pilot-v1"
FAMILIES = ("balance", "goal", "position", "missing")
SPLITS = {"train": range(8), "validation": range(8, 10), "evaluation": range(10, 14)}
ID_PREFIX = ("alfa", "bravo", "cedr", "dub", "echo", "fialka", "gama", "horizont",
             "iris", "jantar", "kometa", "lipa", "meteor", "neon")
INSTRUCTION = ('Vrať pouze JSON objekt s klíči "summary" a "evidenceIds". '
               'Odpověz krátkou českou větou pouze podle podkladů. '
               'Použij skutečná ID všech potřebných podkladů, nikoli ID rušivých údajů. '
               'Nedoloženou hodnotu nevymýšlej. Částky už vypočetl finanční systém.')


def example(family, index):
    n = 1379 + 173 * index
    prefix = ID_PREFIX[index]
    # IDs vary across every split and case. Their semantic role is not encoded.
    ids = [f"{prefix}-{chr(97+(index+j*3+FAMILIES.index(family))%8)}" for j in range(3)]
    a, b, c = ids
    if family == "balance":
        facts = [(a, f"Aktuální zůstatek: {n} Kč."), (b, f"Původní vklad: {n+431} Kč."),
                 (c, "Zůstatek je doložen k datu výpisu.")]
        used, numbers = [a], [n]
        answer = f"Aktuální zůstatek je {n} Kč."
        train_questions = ("Jaký je aktuální zůstatek?", "Kolik je na účtu nyní?", "Uveď aktuální zůstatek.")
        test_questions = ("Jakou částku ukazuje poslední stav účtu?", "Kolik peněz je podle výpisu k dispozici?",
                          "Zajímá mě stav účtu, nikoli vklady.", "Jaký stav účtu evidujeme teď?")
    elif family == "goal":
        facts = [(a, f"Chybí do cíle: {n+53} Kč."), (b, f"Cílová částka: {n+5021} Kč."),
                 (c, f"Naspořená částka: {4968} Kč.")]
        used, numbers = [a, b], [n+53, n+5021]
        answer = f"Do cíle {n+5021} Kč chybí {n+53} Kč."
        train_questions = ("Uveď cílovou a chybějící částku.", "Jaký je cíl a kolik chybí?", "Kolik chybí a do jakého cíle?")
        test_questions = ("Na jakou částku mířím a jak velká mezera zbývá?", "Jaká je cílová suma a nedostatek do ní?",
                          "Chci vědět jak celý cíl, tak zbývající část.", "Zrekapituluj částku cíle a dosud chybějící peníze.")
    elif family == "position":
        pnl = -(n//7) if index % 2 else n//7
        facts = [(a, f"Současná hodnota pozice: {n+79} Kč."), (b, f"Nerealizovaný výsledek: {pnl} Kč."),
                 (c, f"Původní vklad na účet: {n+701} Kč.")]
        used, numbers = [a, b], [n+79, pnl]
        answer = f"Hodnota pozice je {n+79} Kč, nerealizovaný výsledek {pnl} Kč."
        train_questions = ("Uveď hodnotu pozice a nerealizovaný výsledek.", "Jaká je hodnota a výsledek pozice?", "Kolik má pozice a jaký je její nerealizovaný výsledek?")
        test_questions = ("Co má investice teď za hodnotu a jaký je dosud nerealizovaný výsledek?",
                          "Shrň současnou cenu celé pozice i její nerealizovaný zisk nebo ztrátu.",
                          "Potřebuji současnou hodnotu investice společně s nerealizovaným výsledkem.",
                          "Jaká je hodnota držené pozice a výsledek bez prodeje?")
    elif family == "missing":
        facts = [(a, f"Cena za kus: {n+61} Kč."), (b, "Počet kusů ani celková hodnota nejsou doloženy."),
                 (c, f"Vklad na účet: {n+923} Kč.")]
        used, numbers = [b], []
        answer = "Celkovou hodnotu pozice nelze určit, počet kusů není doložen."
        train_questions = ("Jaká je celková hodnota pozice?", "Uveď hodnotu celé pozice.", "Je známá celková hodnota pozice?")
        test_questions = ("Kolik stojí všechny držené kusy dohromady?", "Lze z podkladů zjistit cenu celé investice?",
                          "Jakou hodnotu mají dohromady moje kusy?", "Je možné doložit hodnotu celé držené pozice?")
    else:
        raise ValueError("Invalid fixture family")
    # Change evidence order independently of its role. Evaluation wording and
    # layout are disjoint from training, though task families intentionally recur.
    shift = (index + FAMILIES.index(family)) % 3
    ordered = facts[shift:] + facts[:shift]
    if index % 2:
        ordered.reverse()
    if index < 10:
        question = train_questions[index % 3]
        prompt = INSTRUCTION + "\nPodklady:\n" + "\n".join(f"[{k}] {v}" for k,v in ordered) + "\nOtázka: " + question
    else:
        question = test_questions[index-10]
        prompt = INSTRUCTION + "\nDotaz klienta: " + question + "\nVýpis systému:\n" + "\n".join(f"ID={k}; {v}" for k,v in ordered)
    expected = {"summary": answer, "evidenceIds": used}
    row = {"messages": [{"role": "user", "content": prompt},
                        {"role": "assistant", "content": json.dumps(expected, ensure_ascii=False)}]}
    return row, {"family": family, "allowedIds": ids, "expectedNumbers": numbers}


def corpus():
    rows, meta = {}, {}
    manifest = {"schema": "financeos-evidence-transfer-fixture-v1", "syntheticOnly": True}
    for split, indexes in SPLITS.items():
        pairs = [example(family, i) for i in indexes for family in FAMILIES]
        rows[split], meta[split] = [p[0] for p in pairs], [p[1] for p in pairs]
        raw = "".join(json.dumps(r, ensure_ascii=False)+"\n" for r in rows[split]).encode("utf-8")
        manifest[split] = {"count": len(rows[split]), "sha256": sha(raw)}
        rows[split] = parse_rows(raw, manifest[split])
    return manifest, rows, meta


def diagnostics(output, expected, meta):
    failure = {"validFormat": False, "exactEvidence": False, "numericMatch": False, "exactExpected": False}
    if not output["stopped"]:
        return failure
    try:
        value = json.loads(output["content"], object_pairs_hook=unique_object)
    except (ValueError, TypeError):
        return failure
    if not isinstance(value, dict) or set(value) != {"summary","evidenceIds"}:
        return failure
    summary, ids = value["summary"], value["evidenceIds"]
    if (not isinstance(summary, str) or not 0 < len(summary.strip()) <= 1200 or
            not isinstance(ids, list) or not ids or not all(isinstance(x,str) for x in ids) or
            len(set(ids)) != len(ids) or not set(ids) <= set(meta["allowedIds"])):
        return failure
    evidence = set(ids) == set(expected["evidenceIds"])
    # Integer-token equality is a lexical diagnostic, not semantic validation.
    # In particular a missing-value answer with no digits can still be wrong.
    lexical = re.sub(r"(?<=\d)[ \u00a0\u202f](?=\d{3}\b)", "", summary.replace("−","-"))
    numeric = sorted(int(x) for x in re.findall(r"(?<!\d)-?\d+(?!\d)", lexical)) == sorted(meta["expectedNumbers"])
    return {"validFormat": True, "exactEvidence": evidence, "numericMatch": numeric,
            "exactExpected": evidence and normalized(summary) == normalized(expected["summary"])}


def run_experiment(model, output, checkpoint, *, corpus_fn, schema, context_limit=512, additional_diagnostics=None):
    if context_limit not in (512, 768):
        raise ValueError("Unsupported pilot context limit")
    base, before, model_id, revision, digest = require_checkpoint(model, checkpoint)
    out = Path(output).resolve()
    if out.exists() or not out.parent.is_dir() or out == base or base in out.parents or out in base.parents:
        raise ValueError("Expected new separate output")
    offline_environment()
    import torch
    torch.set_num_threads(2)
    manifest, rows, meta = corpus_fn()
    fit_manifest = {k:v for k,v in manifest.items() if k != "evaluation"}
    fit_rows = {k:rows[k] for k in ("train","validation")}
    args = SimpleNamespace(model=base, output=out, device="cpu", method="lora", dtype="float32",
                           rank=8, epochs=3, learning_rate=0.001, max_length=context_limit, seed=42)
    start = time.monotonic()
    with contextlib.redirect_stdout(sys.stderr):
        report = fit_adapter(args, fit_manifest, None, fit_rows, run_kind="synthetic-smoke")
    elapsed = time.monotonic()-start
    if report["review"] is not None or report["runKind"] != "synthetic-smoke":
        raise ValueError("Pilot mislabeled")
    runtime, tokenizer = load_runtime(base, out, "cpu", 8)
    observations = []
    for i, (row, info) in enumerate(zip(rows["evaluation"],meta["evaluation"])):
        prompt = row["messages"][0]["content"]
        expected = json.loads(row["messages"][1]["content"])
        ids = prompt_tokens(tokenizer, prompt, context_limit, 128)
        answers = {}
        for mode in (("base","adapter") if i%2==0 else ("adapter","base")):
            with runtime.disable_adapter() if mode=="base" else contextlib.nullcontext():
                value = generate_case(runtime, tokenizer, ids, "cpu", 128)
                extra = additional_diagnostics(runtime, tokenizer, row, info) if additional_diagnostics else {}
            answers[mode] = {**value, **diagnostics(value, expected, info), **extra}
        observations.append({"id":f"transfer-{i+1}","prompt":prompt,"expected":expected,**info,**answers})
    if (require_checkpoint(base,checkpoint)[1]!=before or
        report["adapterSha256"]!=hash_regular_file(out/"adapter_model.safetensors") or
        report["adapterConfigSha256"]!=hash_regular_file(out/"adapter_config.json")):
        raise ValueError("Files changed")
    totals = {mode:{key:sum(o[mode][key] for o in observations)
                    for key in ("stopped","validFormat","exactEvidence","numericMatch","exactExpected")}
              for mode in ("base","adapter")}
    return {"schema":schema,"model":model_id,"revision":revision,"weightsSha256":digest,
            "dataset":manifest,"syntheticOnly":True,"reviewedCorpus":False,"configuration":report["configuration"],
            "trainableParameters":report["trainableParameters"],"totalParameters":report["totalParameters"],
            "validationLossBefore":report["validationLossBefore"],"epochs":report["epochs"],"versions":report["versions"],
            "trainingSeconds":round(elapsed,3),"peakProcessRssKiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if resource is not None and sys.platform.startswith("linux") else None,
            "baseFilesUnchanged":True,"adapterReloaded":True,"observations":observations,"totals":totals,
            "semanticQualityMeasured":False,"holdoutUsed":False,"deployable":False,
            "limitations":["Same authored task families across splits; evaluation uses unseen wording, IDs, numeric inputs and layout.",
                           "Lexical metrics are not semantic correctness. Missing cases without digits still require human review.",
                           "One seed and fixed small synthetic development task, not FinanceOS holdout or reviewed corpus."]}


def run(model, output, checkpoint):
    return run_experiment(model, output, checkpoint, corpus_fn=corpus, schema=SCHEMA)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",required=True)
    parser.add_argument("--output",required=True)
    parser.add_argument("--checkpoint",choices=["smollm2","qwen25"],required=True)
    parser.add_argument("--pilot-confirmed",action="store_true",required=True)
    args=parser.parse_args()
    print(json.dumps(run(args.model,args.output,args.checkpoint),ensure_ascii=False,indent=2,allow_nan=False))


if __name__=="__main__":
    main()
