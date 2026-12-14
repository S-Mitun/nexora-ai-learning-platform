"""U3 (M15): BAAI/bge-reranker-v2-m3 scores for the passages the search would show it (Apache 2.0, 2.3 GB on disk,
already in <NEXORA_DATA_DIR>/models/bge-reranker-v2-m3).

  python ml/retrieval_tune/rerank.py score --split dev     scores on the graphics card, saved outside git
  python ml/retrieval_tune/rerank.py speed                 seconds per question on the processor, as the app would run

The old laptop ran out of memory here: this loads the weights straight to the card in half precision and sends small
batches of similar length.
"""

from __future__ import annotations

import argparse
import json
import os
import pickle
import sys
import time
from pathlib import Path

os.environ["USE_HUB_KERNELS"] = "NO"  # never fetch compiled code from the internet

import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data  # noqa: E402
from ranking import Params, fused  # noqa: E402

MODEL = data.settings.data_dir / "models/bge-reranker-v2-m3"
DEPTH = 30  # the largest rerank depth the tuner may use
MAX_TOKENS = 512


def load(device: str):
    tok = AutoTokenizer.from_pretrained(MODEL)
    dtype = torch.float16 if device == "cuda" else torch.bfloat16  # 1.1 GB instead of 2.3 GB of memory
    model = AutoModelForSequenceClassification.from_pretrained(MODEL, dtype=dtype, low_cpu_mem_usage=True)
    return tok, model.to(device).eval()


@torch.inference_mode()
def score(tok, model, pairs: list[tuple[str, str]], device: str, batch: int) -> list[float]:
    order = sorted(range(len(pairs)), key=lambda i: len(pairs[i][0]) + len(pairs[i][1]))
    out = [0.0] * len(pairs)
    for at in range(0, len(order), batch):
        ids = order[at: at + batch]
        enc = tok([pairs[i][0] for i in ids], [pairs[i][1] for i in ids], padding=True, truncation=True,
                  max_length=MAX_TOKENS, return_tensors="pt").to(device)
        for i, s in zip(ids, torch.sigmoid(model(**enc).logits.view(-1).float()).tolist(), strict=True):
            out[i] = s
    return out


def wanted(item: dict) -> list[int]:
    """Every passage some setting could put in the first DEPTH: the top of both lists under very different weights."""
    need: set[int] = set()
    for k in (1, 10, 100):
        for w in (0.2, 1.0, 3.0):
            need |= {i for i, _ in fused(item["present"], Params(rrf_k=k, candidates=60, w_words=w))[:DEPTH]}
    return sorted(need)


def run_scores(tag: str, split: str) -> None:
    tok, model = load("cuda")
    for lang in data.LANGS:
        cands = data.build(lang, split, model_name="", tag=tag)
        path = data.WORK / f"rerank.{tag}.{lang}.{split}.pkl"
        if path.is_file() and pickle.loads(path.read_bytes())["fingerprint"] == cands["fingerprint"]:
            print(lang, split, "already scored")
            continue
        t = time.time()
        need = [wanted(it) for it in cands["items"]]
        pairs = [(it["q"], cands["passages"][i]) for it, ids in zip(cands["items"], need, strict=True) for i in ids]
        flat = iter(score(tok, model, pairs, "cuda", 32))
        scores = [{i: next(flat) for i in ids} for ids in need]
        path.write_bytes(pickle.dumps({"fingerprint": cands["fingerprint"], "scores": scores}))
        print(f"{lang} {split}: {len(pairs)} pairs, {time.time() - t:.0f} s, "
              f"peak {torch.cuda.max_memory_allocated() / 1e9:.1f} GB", flush=True)


def speed() -> None:
    tok, model = load("cpu")
    out = {}
    for lang in data.LANGS:
        cands = data.build(lang, "dev", model_name="", tag="e5")
        for depth in (5, 10):
            times = []
            for it in cands["items"][:4]:
                ids = [i for i, _ in fused(it["present"], Params())[:depth]]
                t = time.perf_counter()
                score(tok, model, [(it["q"], cands["passages"][i]) for i in ids], "cpu", depth)
                times.append(time.perf_counter() - t)
            out[f"{lang}.{depth}"] = round(sorted(times)[len(times) // 2], 2)
            print(lang, depth, "passages:", out[f"{lang}.{depth}"], "s per question (median)", flush=True)
    (data.WORK / "rerank_cpu_seconds.json").write_text(json.dumps(out), encoding="utf-8")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=("score", "speed"))
    ap.add_argument("--split", default="dev")
    ap.add_argument("--tag", default="e5")
    a = ap.parse_args()
    if a.step == "score":
        run_scores(a.tag, a.split)
    else:
        speed()
