"""U3 data: train, dev and frozen test splits per language, and the two search lists for every question.

* Tamil, Telugu: IndicQA (ai4bharat, CC0). Whole articles go to one split (train 40 %, dev 30 %, test 30 %), so no
  paragraph is ever in two splits.
* English: SciQ (allenai/sciq, CC BY-NC 3.0): its own train, validation (dev) and test files.

Rules: everything is tuned on dev; the test split is scored once per finished candidate (see report.json "test_runs").

For every question two situations are built, as in 12R:
  present: all passages of the split are in the library;
  absent:  the whole paragraph that holds the answer is removed, so the right reply is "not in your files".
Each situation keeps the best passages by meaning (cosine) and by words (the database's keyword rule).

Datasets and vectors stay in <NEXORA_DATA_DIR>; only metrics are committed.
"""

from __future__ import annotations

import hashlib
import json
import pickle
import random
import sys
import unicodedata
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.core.config import settings  # noqa: E402
from app.documents.chunking import split_plain  # noqa: E402
from app.rag import terms as rag_terms  # noqa: E402

INDICQA = settings.data_dir / "datasets/indicqa"
WORK = settings.data_dir / "datasets/u3_retrieval"
SEED = 20261214
SHARES = {"train": 0.4, "dev": 0.3, "test": 0.3}
SCIQ_FILE = {"train": "data/train-00000-of-00001.parquet", "dev": "data/validation-00000-of-00001.parquet",
             "test": "data/test-00000-of-00001.parquet"}
SCIQ_QUESTIONS = {"train": 4000, "dev": 600, "test": 600}
DEPTH = 100  # kept per search list: deeper than any setting the tuning may try
LANGS = ("en", "ta", "te")


def indicqa(lang: str, split: str) -> dict:
    data = json.loads((INDICQA / f"indicqa.{lang}.json").read_text(encoding="utf-8"))["data"]
    order = list(range(len(data)))
    random.Random(SEED).shuffle(order)
    a = round(len(order) * SHARES["train"])
    b = a + round(len(order) * SHARES["dev"])
    chosen = {"train": order[:a], "dev": order[a:b], "test": order[b:]}[split]
    passages: list[str] = []
    group: list[int] = []
    questions: list[dict] = []
    unanswerable: list[dict] = []
    paragraphs = [p for i in chosen for p in data[i]["paragraphs"]]
    for pi, p in enumerate(paragraphs):
        spans = split_plain(p["context"])
        offset = len(passages)
        passages.extend(s[2] for s in spans)
        group.extend([pi] * len(spans))
        for qa in p["qas"]:
            q = " ".join(qa["question"].split())
            if not q:
                continue
            if not qa["answers"] or not qa["answers"][0]["text"].strip():
                unanswerable.append({"q": q, "group": pi})
                continue
            at = qa["answers"][0]["answer_start"]
            hit = next((i for i, (s, e, _) in enumerate(spans) if s <= at < e), None)
            if hit is not None:
                questions.append({"q": q, "gold": offset + hit})
    return {"lang": lang, "split": split, "passages": passages, "group": group, "questions": questions,
            "unanswerable": unanswerable}


def sciq(split: str) -> dict:
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    rows = pq.read_table(hf_hub_download("allenai/sciq", SCIQ_FILE[split], repo_type="dataset")).to_pylist()
    passages: list[str] = []
    index: dict[str, int] = {}
    qs: list[tuple[str, int]] = []
    for r in rows:
        support = (r.get("support") or "").strip()
        if len(support) < 40:
            continue
        if support not in index:
            index[support] = len(passages)
            passages.append(support)
        qs.append((" ".join(r["question"].split()), index[support]))
    rng = random.Random(SEED)
    rng.shuffle(qs)
    qs = qs[: SCIQ_QUESTIONS[split]]
    if split != "train":  # the rest of the split's passages stay in as distractors
        keep = list(range(len(passages)))
    else:
        keep = sorted({g for _, g in qs})
    remap = {old: new for new, old in enumerate(keep)}
    return {"lang": "en", "split": split, "passages": [passages[i] for i in keep],
            "group": list(range(len(keep))), "questions": [{"q": q, "gold": remap[g]} for q, g in qs],
            "unanswerable": []}


def load(lang: str, split: str) -> dict:
    return sciq(split) if lang == "en" else indicqa(lang, split)


def fingerprint(d: dict) -> str:
    text = json.dumps([d["passages"], d["questions"], d["unanswerable"]], ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()[:16]


# ------------------------------------------------------------------------------------------------- keyword search
class Words:
    """The database's keyword rule (app.rag.terms.matches) over a fixed set of passages, with the text prepared once."""

    def __init__(self, passages: list[str]) -> None:
        self.hay = [unicodedata.normalize("NFKC", p).lower() for p in passages]
        self.cache: dict[str, np.ndarray] = {}

    def counts(self, term: str) -> np.ndarray:
        if term not in self.cache:
            if rag_terms._INDIC.search(term):
                self.cache[term] = np.asarray([h.count(term) for h in self.hay], dtype=np.int32)
            else:
                # `matches` uses a regular expression; only passages that contain the letters can match it
                self.cache[term] = np.asarray(
                    [rag_terms.matches(term, h) if term in h else 0 for h in self.hay], dtype=np.int32)
        return self.cache[term]

    def scores(self, terms: list[str]) -> np.ndarray:
        """Different question words found (longer ones count more) x 1000 + how often they occur (keyword_chunks)."""
        out = np.zeros(len(self.hay), dtype=np.float64)
        for t in terms:
            c = self.counts(t)
            out += (c > 0) * len(t) * 1000 + c
        return out


def top(scores: np.ndarray, keep: np.ndarray, *, positive: bool) -> list[tuple[int, float]]:
    out = []
    for i in np.argsort(-scores, kind="stable"):
        if not keep[i]:
            continue
        if positive and scores[i] <= 0:
            break
        out.append((int(i), float(scores[i])))
        if len(out) == DEPTH:
            break
    return out


def candidates(d: dict, pv: np.ndarray, qv: np.ndarray, uv: np.ndarray | None) -> dict:
    """Both search lists for every question, with the answer's paragraph present and absent."""
    words = Words(d["passages"])
    group = np.asarray(d["group"])
    everything = np.ones(len(group), dtype=bool)
    items = []
    for q, v in zip(d["questions"], qv, strict=True):
        terms = rag_terms.keyword_terms(q["q"])
        sims, ws = pv @ v, words.scores(terms)
        without = group != group[q["gold"]]
        items.append({**q, "terms": terms,
                      "present": {"meaning": top(sims, everything, positive=False),
                                  "words": top(ws, everything, positive=True)},
                      "absent": {"meaning": top(sims, without, positive=False),
                                 "words": top(ws, without, positive=True)}})
    un = []
    for q, v in zip(d["unanswerable"], uv if uv is not None else [], strict=True):
        terms = rag_terms.keyword_terms(q["q"])
        un.append({**q, "terms": terms,
                   "present": {"meaning": top(pv @ v, everything, positive=False),
                               "words": top(words.scores(terms), everything, positive=True)}})
    return {"lang": d["lang"], "split": d["split"], "fingerprint": fingerprint(d), "passages": d["passages"],
            "group": d["group"], "items": items, "unanswerable": un}


def encoder(model: str = "intfloat/multilingual-e5-small"):
    import torch
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(model, device="cuda" if torch.cuda.is_available() else "cpu")


def encode(model, texts: list[str], kind: str) -> np.ndarray:
    if not texts:
        return np.zeros((0, 384), dtype=np.float32)
    return np.asarray(model.encode([f"{kind}: {t}" for t in texts], normalize_embeddings=True, batch_size=64,
                                   show_progress_bar=False), dtype=np.float32)


def build(lang: str, split: str, *, model_name: str, tag: str, model=None, fresh: bool = False) -> dict:
    """Candidates for one language and split with one embedding model (cached outside git)."""
    WORK.mkdir(parents=True, exist_ok=True)
    d = load(lang, split)
    path = WORK / f"cands.{tag}.{lang}.{split}.pkl"
    if path.is_file() and not fresh:
        saved = pickle.loads(path.read_bytes())  # our own file, written below
        if saved["fingerprint"] == fingerprint(d):
            return saved
    model = model or encoder(model_name)
    out = candidates(d, encode(model, d["passages"], "passage"),
                     encode(model, [q["q"] for q in d["questions"]], "query"),
                     encode(model, [q["q"] for q in d["unanswerable"]], "query"))
    path.write_bytes(pickle.dumps(out))
    return out


if __name__ == "__main__":
    seen: dict[str, set[str]] = {}
    for lang in LANGS:
        for split in ("train", "dev", "test"):
            d = load(lang, split)
            overlap = {s: len(seen.get(f"{lang}.{s}", set()) & set(d["passages"])) for s in ("train", "dev")
                       if s != split and f"{lang}.{s}" in seen}
            seen[f"{lang}.{split}"] = set(d["passages"])
            print(f"{lang} {split}: {len(d['passages'])} passages, {len(d['questions'])} questions, "
                  f"{len(d['unanswerable'])} unanswerable, shared passages {overlap}, {fingerprint(d)}")
