"""U3 (M16): fine-tune the search model (multilingual-e5-small, MIT) on question and passage pairs in en, ta and te.

Training pairs: the train split only (data.py): IndicQA Tamil and Telugu, SciQ English. Each question is pulled towards
the passage that answers it and pushed away from the other passages in the batch and from a "hard" one: a passage
today's search ranks high for it although it does not hold the answer.

Tamil and Telugu have few pairs (about 520 each), so every epoch sees them three times and English once.
After each epoch: validation loss and dev MRR by meaning alone and through the whole search. After training, the new
weights are also mixed with the original ones (0.25, 0.5, 0.75, 1): mixing keeps what the model already knew.
The kept one has the best dev value; English may not fall by more than 0.005.

Weights: <NEXORA_DATA_DIR>/models/e5-small-nexora (outside git). Log: ml/retrieval_tune/finetune_report.json.
Run (GPU): PYTHONUTF8=1 python ml/retrieval_tune/finetune_e5.py [--epochs 8]
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import time
from pathlib import Path

os.environ["USE_HUB_KERNELS"] = "NO"  # never fetch compiled code from the internet

import numpy as np
import torch
from sentence_transformers import SentenceTransformer  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data  # noqa: E402
from ranking import Overlap, Params, metrics, rank_of, ranks  # noqa: E402

from app.rag import retrieve as rag  # noqa: E402

BASE = "intfloat/multilingual-e5-small"
OUT = data.settings.data_dir / "models/e5-small-nexora"
REPORT = Path(__file__).with_name("finetune_report.json")
TEMPERATURE = 0.02
BATCH = 24
MAX_TOKENS = 256  # fits a 6 GB card together with the gradients
HARD = 1
ENGLISH_PAIRS = 1500  # English is strong already; enough of it to keep it that way
REPEAT = {"en": 1, "ta": 3, "te": 3}


def pairs(split: str) -> list[dict]:
    out = []
    for lang in data.LANGS:
        c = data.build(lang, split, model_name="", tag="e5")
        for it in c["items"][:ENGLISH_PAIRS if lang == "en" else None]:
            gold = it["gold"]
            hard = [i for i, _ in it["present"]["meaning"][:12] if i != gold and c["group"][i] != c["group"][gold]]
            out.append({"lang": lang, "q": it["q"], "p": c["passages"][gold],
                        "hard": [c["passages"][i] for i in hard[:6]], "key": (lang, gold)})
    return out


def batches(rows: list[dict], rng: random.Random) -> list[list[dict]]:
    """Batches of one language each (the wrong answers are then in the same language: harder), no passage twice."""
    out = []
    for lang in data.LANGS:
        pool = [r for r in rows if r["lang"] == lang for _ in range(REPEAT[lang])]
        rng.shuffle(pool)
        waiting: list[dict] = []
        batch: list[dict] = []
        for r in pool + [None]:
            if r is not None:
                waiting.append(r)
            used = {b["key"] for b in batch}
            for w in list(waiting):
                if w["key"] not in used:
                    batch.append(w)
                    used.add(w["key"])
                    waiting.remove(w)
                if len(batch) == BATCH:
                    out.append(batch)
                    batch, used = [], set()
        if len(batch) >= 8:
            out.append(batch)
    rng.shuffle(out)
    return out


def embed(model: SentenceTransformer, texts: list[str]) -> torch.Tensor:
    feats = model.tokenize(texts) if not hasattr(model, "preprocess") else model.preprocess(texts)
    feats = {k: v.to(model.device) if hasattr(v, "to") else v for k, v in feats.items()}
    return torch.nn.functional.normalize(model(feats)["sentence_embedding"], dim=-1)


def loss_of(model: SentenceTransformer, batch: list[dict], rng: random.Random) -> torch.Tensor:
    q = embed(model, [f"query: {r['q']}" for r in batch])
    docs = [f"passage: {r['p']}" for r in batch]
    for r in batch:
        docs += [f"passage: {h}" for h in rng.sample(r["hard"], min(HARD, len(r["hard"])))]
    sims = q @ embed(model, docs).T / TEMPERATURE
    return torch.nn.functional.cross_entropy(sims.float(), torch.arange(len(batch), device=sims.device))


def app_params(lang: str) -> Params:
    t = rag.TUNING[lang]
    return Params(rrf_k=t.rrf_k, candidates=t.candidates, w_meaning=t.w_meaning, w_words=t.w_words,
                  mmr_lambda=t.mmr_lambda)


class Dev:
    def __init__(self) -> None:
        self.sets = {lang: data.load(lang, "dev") for lang in data.LANGS}
        self.overlap = {lang: Overlap(d["passages"]) for lang, d in self.sets.items()}

    def __call__(self, model: SentenceTransformer) -> dict:
        model.eval()
        trained_at, model.max_seq_length = model.max_seq_length, 512  # scored on whole passages, as the app does
        out = {}
        for lang, d in self.sets.items():
            pv = data.encode(model, d["passages"], "passage")
            qv = data.encode(model, [q["q"] for q in d["questions"]], "query")
            c = data.candidates({**d, "unanswerable": []}, pv, qv, None)
            alone = [rank_of([i for i, _ in it["present"]["meaning"][:10]], it["gold"]) for it in c["items"]]
            out[lang] = {"meaning_mrr": metrics(alone)["mrr"],
                         "search_mrr": metrics(ranks(c, app_params(lang), self.overlap[lang]))["mrr"]}
        model.max_seq_length = trained_at
        return out


def value(d: dict, start: dict) -> float:
    """Mean search MRR of Tamil and Telugu; English may not pay for it."""
    if d["en"]["search_mrr"] < start["en"]["search_mrr"] - 0.005:
        return -1.0
    return (d["ta"]["search_mrr"] + d["te"]["search_mrr"]) / 2


def main(epochs: int, lr: float) -> None:
    torch.manual_seed(data.SEED)
    rng = random.Random(data.SEED)
    train, val = pairs("train"), pairs("dev")
    print(f"pairs: train { {x: sum(r['lang'] == x for r in train) for x in data.LANGS} }, dev {len(val)}", flush=True)
    model = SentenceTransformer(BASE, device="cuda")
    model.max_seq_length = MAX_TOKENS
    original = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
    dev = Dev()
    start = dev(model)
    print("before:", json.dumps(start), flush=True)
    val_batches = batches(val, random.Random(1))

    def val_loss() -> float:
        model.eval()
        with torch.inference_mode(), torch.autocast("cuda", dtype=torch.bfloat16):
            return float(np.mean([loss_of(model, b, random.Random(2)).item() for b in val_batches]))

    steps = len(batches(train, random.Random(0))) * epochs
    decay = [p for n, p in model.named_parameters() if p.ndim > 1]
    plain = [p for n, p in model.named_parameters() if p.ndim <= 1]
    opt = torch.optim.AdamW([{"params": decay, "weight_decay": 0.01}, {"params": plain, "weight_decay": 0.0}], lr=lr)
    warm = max(1, steps // 10)


    def rate(s: int) -> float:
        return (s + 1) / warm if s < warm else 0.5 * (1 + math.cos(math.pi * (s - warm) / max(1, steps - warm)))

    sched = torch.optim.lr_scheduler.LambdaLR(opt, rate)
    log = [{"epoch": 0, "train_loss": None, "val_loss": round(val_loss(), 4), "dev": start}]
    print(log[0], flush=True)
    best = {"value": value(start, start), "epoch": 0, "mix": 0.0}
    states: dict[int, dict] = {}
    for epoch in range(1, epochs + 1):
        t = time.time()
        model.train()
        seen = []
        for b in batches(train, rng):
            with torch.autocast("cuda", dtype=torch.bfloat16):
                loss = loss_of(model, b, rng)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            opt.zero_grad(set_to_none=True)
            seen.append(loss.item())
        d = dev(model)
        log.append({"epoch": epoch, "train_loss": round(float(np.mean(seen)), 4), "val_loss": round(val_loss(), 4),
                    "dev": d, "value": round(value(d, start), 4), "seconds": round(time.time() - t)})
        print(json.dumps(log[-1]), flush=True)
        if value(d, start) > best["value"]:
            best = {"value": value(d, start), "epoch": epoch, "mix": 1.0}
        states = {epoch: {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}} if (
            best["epoch"] == epoch or not states) else states
    trained_epoch, trained = next(iter(states.items()))
    mixes = []
    for mix in (0.25, 0.5, 0.75):
        model.load_state_dict({k: (original[k] * (1 - mix) + trained[k] * mix) if original[k].is_floating_point()
                               else original[k] for k in original})
        d = dev(model)
        mixes.append({"epoch": trained_epoch, "mix": mix, "dev": d, "value": round(value(d, start), 4)})
        print(json.dumps(mixes[-1]), flush=True)
        if value(d, start) > best["value"]:
            best = {"value": value(d, start), "epoch": trained_epoch, "mix": mix}
    report = {"base": BASE, "pairs": {x: sum(r["lang"] == x for r in train) for x in data.LANGS},
              "settings": {"epochs": epochs, "lr": lr, "batch": BATCH, "temperature": TEMPERATURE,
                           "hard_negatives": HARD, "max_tokens": MAX_TOKENS, "repeat": REPEAT},
              "log": log, "mixes": mixes, "best": {**best, "value": round(best["value"], 4)},
              "before": round(value(start, start), 4)}
    REPORT.write_bytes((json.dumps(report, indent=1) + "\n").encode())
    if best["mix"] == 0.0:
        print("no epoch beat the original model on dev: nothing saved")
        return
    m = best["mix"]
    model.load_state_dict({k: (original[k] * (1 - m) + trained[k] * m) if original[k].is_floating_point()
                           else original[k] for k in original})
    model.max_seq_length = 512
    OUT.mkdir(parents=True, exist_ok=True)
    model.half().save(str(OUT))
    print("best", best, "saved to", OUT)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--lr", type=float, default=2e-5)
    a = ap.parse_args()
    main(a.epochs, a.lr)
