"""11R embedding evaluation: which model finds the right passage for a question, in English, Tamil and Telugu?

Task (what Nexora does when it searches your materials): every article/support text is cut into ~300-token passages
with Nexora's own splitter (app/documents/chunking.split_plain). For each question, all passages of the language are
ranked by cosine similarity and we look at where the passage containing the answer lands.

Data (outside git):
* English — SciQ test split (science questions with their supporting paragraph; allenai/sciq, CC BY-NC 3.0).
* Tamil, Telugu — IndicQA (ai4bharat, CC0): Wikipedia paragraphs with questions and answer spans.

Models — run exactly as in production (same task types and "query:/passage:" prefixes):
* gemini-embedding-001 (768 dims), gemini-embedding-2 (768 dims) — cloud
* intfloat/multilingual-e5-small (384 dims) — offline on this computer

Metrics: recall@1/5/10 and MRR per language. `most_accurate` = best mean recall@5 (ties → MRR) among models measured on
all three languages; `chosen` = the most accurate model that can serve a student without a daily cap (Gemini's free
tier embeds ~1000 texts per model per day — every upload passage and every search uses one). Only metrics are committed
(ml/embedding_eval/report.json); vectors are cached in D:/NexoraData/datasets/embedding_eval_cache.

Gemini's free tier embeds 100 texts per minute per model: the run takes ~20 minutes; every batch is cached.
Run: PYTHONUTF8=1 D:/anaconda/envs/nexora-ai/python.exe -I ml/embedding_eval/eval.py [--sample 300]
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import random
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.core.config import get_settings  # noqa: E402
from app.documents.chunking import split_plain  # noqa: E402
from app.providers.base import ProviderError  # noqa: E402
from app.providers.embeddings import GeminiEmbeddings, LocalEmbeddings  # noqa: E402

INDICQA = Path("D:/NexoraData/datasets/indicqa")
CACHE = Path("D:/NexoraData/datasets/embedding_eval_cache")
OUT = Path(__file__).with_name("report.json")
SEED = 20261119
NO_DAILY_CAP = {"multilingual-e5-small"}  # runs on this computer: no quota


# ------------------------------------------------------------------------------------------------------ datasets
def indicqa(lang: str, contexts: int, questions: int) -> dict:
    data = json.loads((INDICQA / f"indicqa.{lang}.json").read_text(encoding="utf-8"))["data"]
    paragraphs = [p for article in data for p in article["paragraphs"]
                  if any(q["answers"] and q["answers"][0]["text"].strip() for q in p["qas"])]
    rng = random.Random(SEED)
    rng.shuffle(paragraphs)
    paragraphs = paragraphs[:contexts]
    passages: list[str] = []
    qs: list[tuple[str, int]] = []
    for p in paragraphs:
        spans = split_plain(p["context"])
        offset = len(passages)
        passages.extend(s[2] for s in spans)
        for q in p["qas"]:
            if not q["answers"] or not q["answers"][0]["text"].strip():
                continue
            at = q["answers"][0]["answer_start"]
            hit = next((i for i, (a, b, _) in enumerate(spans) if a <= at < b), None)
            if hit is not None and q["question"].strip():
                qs.append((q["question"].strip(), offset + hit))
    rng.shuffle(qs)
    return {"passages": passages, "questions": qs[:questions]}


def sciq(questions: int) -> dict:
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    path = hf_hub_download("allenai/sciq", "data/test-00000-of-00001.parquet", repo_type="dataset")
    rows = pq.read_table(path).to_pylist()
    passages: list[str] = []
    index: dict[str, int] = {}
    qs: list[tuple[str, int]] = []
    for r in rows:
        support = (r.get("support") or "").strip()
        if not support:
            continue
        if support not in index:
            index[support] = len(passages)
            passages.append(support)
        qs.append((r["question"].strip(), index[support]))
    rng = random.Random(SEED)
    rng.shuffle(qs)
    qs = qs[:questions]
    keep = sorted({g for _, g in qs} | set(rng.sample(range(len(passages)), min(len(passages), questions))))
    remap = {old: new for new, old in enumerate(keep)}
    return {"passages": [passages[i] for i in keep], "questions": [(q, remap[g]) for q, g in qs]}


# ------------------------------------------------------------------------------------------------------ models
def models() -> dict:
    s = get_settings()
    key = s.GEMINI_API_KEY.get_secret_value() if s.GEMINI_API_KEY else None
    return {
        "gemini-embedding-001": GeminiEmbeddings(key, model="gemini-embedding-001", dim=768,
                                                 base_url=s.GEMINI_BASE_URL),
        "gemini-embedding-2": GeminiEmbeddings(key, model="gemini-embedding-2", dim=768, base_url=s.GEMINI_BASE_URL),
        "multilingual-e5-small": LocalEmbeddings(model="intfloat/multilingual-e5-small", dim=384),
    }


class DailyLimit(Exception):
    """The free tier's daily embedding cap (Google asks to wait hours): this model cannot finish today."""


async def patient(call, *args):
    """Free-tier rate limits: wait and retry the per-minute limit; stop cleanly at the daily one."""
    for attempt in range(6):
        try:
            return await call(*args)
        except ProviderError as exc:
            if not exc.retryable:
                raise
            if attempt == 5:  # minute after minute refused: the day's quota is used up in practice
                raise DailyLimit("free-tier limit reached (refused for 5 minutes in a row)") from exc
            wait = getattr(exc, "retry_after", None) or 61
            if wait > 900:
                raise DailyLimit(f"daily free-tier limit; retry in {wait / 3600:.1f} h") from exc
            print(f"    rate-limited, waiting {wait:.0f}s", flush=True)
            await asyncio.sleep(wait)
    raise RuntimeError("unreachable")


async def embed(model, name: str, texts: list[str], kind: str) -> np.ndarray:
    CACHE.mkdir(parents=True, exist_ok=True)
    out: list[np.ndarray] = []
    step = 100
    for start in range(0, len(texts), step):
        part = texts[start : start + step]
        digest = hashlib.sha1(("\n".join(part)).encode("utf-8")).hexdigest()[:16]  # noqa: S324
        cache = CACHE / f"{name}.{kind}.{digest}.npy"
        if cache.exists():
            out.append(np.load(cache))
            continue
        if isinstance(model, LocalEmbeddings):
            vecs = await asyncio.to_thread(model._encode, model._prefix(part, kind))
        else:
            vecs = await patient(model._batch, part, "RETRIEVAL_QUERY" if kind == "query" else "RETRIEVAL_DOCUMENT")
        arr = np.asarray(vecs, dtype=np.float32)
        np.save(cache, arr)
        out.append(arr)
        print(f"    {name} {kind}: {start + len(part)}/{len(texts)}", flush=True)
    return np.concatenate(out) if out else np.zeros((0, 1), dtype=np.float32)


def metrics(q: np.ndarray, p: np.ndarray, gold: list[int]) -> dict:
    sims = q @ p.T
    ranks = []
    for i, g in enumerate(gold):
        ranks.append(int((sims[i] > sims[i, g]).sum()) + 1)
    r = np.asarray(ranks)
    return {"recall@1": round(float((r <= 1).mean()), 4), "recall@5": round(float((r <= 5).mean()), 4),
            "recall@10": round(float((r <= 10).mean()), 4), "mrr": round(float((1 / r).mean()), 4)}


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=300, help="questions per language")
    ap.add_argument("--contexts", type=int, default=70, help="IndicQA paragraphs per language")
    args = ap.parse_args()
    sets = {"en": sciq(args.sample), "ta": indicqa("ta", args.contexts, args.sample),
            "te": indicqa("te", args.contexts, args.sample)}
    for lang, d in sets.items():
        print(f"{lang}: {len(d['questions'])} questions over {len(d['passages'])} passages", flush=True)
    results: dict = {}

    async def run_model(name: str, model) -> None:
        results[name] = {}
        for lang, d in sets.items():
            t0 = time.time()
            try:
                p = await embed(model, name, d["passages"], "passage")
                q = await embed(model, name, [x[0] for x in d["questions"]], "query")
            except DailyLimit as exc:
                results[name][lang] = {"not_measured": str(exc)}
                print(f"  {name:24s} {lang}: stopped — {exc}", flush=True)
                continue
            results[name][lang] = metrics(q, p, [x[1] for x in d["questions"]])
            print(f"  {name:24s} {lang}: {results[name][lang]}  ({time.time() - t0:.0f}s)", flush=True)
        done = [x for x in sets if "mrr" in results[name][x]]
        results[name]["complete"] = len(done) == len(sets)
        if done:
            results[name]["mean_recall@5"] = round(float(np.mean([results[name][x]["recall@5"] for x in done])), 4)
            results[name]["mean_mrr"] = round(float(np.mean([results[name][x]["mrr"] for x in done])), 4)

    await asyncio.gather(*(run_model(n, m) for n, m in models().items()))
    complete = [n for n in results if results[n].get("complete")] or [n for n in results if "mean_mrr" in results[n]]
    best = max(complete, key=lambda n: (results[n]["mean_recall@5"], results[n]["mean_mrr"]))
    uncapped = [n for n in complete if n in NO_DAILY_CAP] or complete
    chosen = max(uncapped, key=lambda n: (results[n]["mean_recall@5"], results[n]["mean_mrr"]))
    report = {
        "task": "passage retrieval: rank all ~300-token passages of a language for each question",
        "data": {lang: {"questions": len(d["questions"]), "passages": len(d["passages"])} for lang, d in sets.items()},
        "sources": {"en": "allenai/sciq test (support paragraphs)", "ta": "ai4bharat/IndicQA ta",
                    "te": "ai4bharat/IndicQA te"},
        "seed": SEED, "results": results, "most_accurate": best, "chosen": chosen,
        "why_chosen": ("no daily cap: Gemini's free tier embeds ~1000 texts per model per day, and every uploaded "
                       "passage and every search needs one") if chosen != best else "most accurate",
        "date": time.strftime("%Y-%m-%d"),
    }
    OUT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print("most accurate:", best, "| chosen:", chosen)


if __name__ == "__main__":
    asyncio.run(main())
