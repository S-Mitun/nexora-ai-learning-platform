"""Mapping scorer — does page P of a material teach syllabus topic T? (Nexora's own trained model, core rule.)

Features (this file is shared by training in `ml/mapping_scorer/train.py` and by serving, so they never drift):

| Feature | Meaning |
|---|---|
| cos_max / cos_mean | meaning similarity of the topic and the page's passages (MiniLM sentence embeddings) |
| cos_ctx | the same, for the topic read together with its subject ("History and evolution" of *AI*) |
| cos_rank | 1 / rank of this topic among *all your syllabus topics* for this page (1.0 = the best match) |
| cos_margin | how far this topic is ahead of (or behind) the best *other* topic on this page |
| cos_doc_z | how much this page stands out for this topic compared with the material's other pages |
| cos_win, cos_win_rank, cos_win_margin | the same for the page *with its neighbours*: materials keep a topic's |
|   | pages together, so a short slide inherits the meaning of its section |
| coverage | share of the topic's own words that appear on the page |
| phrase | the topic's name appears on the page as a phrase |
| bm25 | keyword relevance of the page for the topic within this material (scaled to the best page) |
| page_words | how much text the page has (log) |

Topic names are cleaned first: generic openings such as "Introduction to", "Basics of" or "Types of" say nothing about
the content and are dropped for matching. Model: gradient-boosted trees (XGBoost, log-loss) with isotonic calibration,
so its score reads as a probability. Embeddings come from sentence-transformers/all-MiniLM-L6-v2, already on disk and
run offline on the CPU.
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger("nexora.ml")

EMBED_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
FEATURES = ("cos_max", "cos_mean", "cos_ctx", "cos_rank", "cos_margin", "cos_doc_z", "cos_win", "cos_win_rank",
            "cos_win_margin", "coverage", "phrase", "bm25", "page_words")
CHUNK_WORDS = 120
MAX_CHUNKS = 6
_GENERIC = re.compile(
    r"^(an?\s+)?(introduction|intro|basics|fundamentals|overview|principles|concepts|types|elements|essentials)"
    r"\s+(to|of|in)\s+|\s+(basics|fundamentals|overview|concepts)$",
    re.I,
)


def clean_topic(title: str) -> str:
    """'Introduction to Artificial Intelligence' → 'Artificial Intelligence'; 'NLP basics' → 'NLP'."""
    out = _GENERIC.sub("", title.strip()).strip(" -:–")
    return out or title.strip()


def _terms(text: str) -> set[str]:
    from app.services.knowledge import terms

    return set(terms(text))


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def chunks(text: str) -> list[str]:
    """~120-word pieces of a page (a short slide stays one piece)."""
    words = text.split()
    if len(words) <= CHUNK_WORDS * 1.3:
        return [" ".join(words)] if words else [""]
    out = [" ".join(words[i : i + CHUNK_WORDS]) for i in range(0, len(words), CHUNK_WORDS)]
    return out[:MAX_CHUNKS]


@lru_cache(maxsize=1)
def embedder() -> Any:
    os.environ.setdefault("HF_HUB_OFFLINE", "1")  # the model is already on disk: never download at run time
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(EMBED_MODEL, device="cpu")


def embed(texts: list[str]) -> np.ndarray:
    if not texts:
        return np.zeros((0, 384), dtype=np.float32)
    return np.asarray(embedder().encode(texts, batch_size=64, normalize_embeddings=True, show_progress_bar=False),
                      dtype=np.float32)


@dataclass
class Scored:
    """Feature tensor for every (page, topic) pair of one material against one syllabus."""

    features: np.ndarray  # (pages, topics, len(FEATURES))
    best_chunk: np.ndarray  # (pages, topics) index of the page piece that matched best (for quoting evidence)
    page_chunks: list[list[str]]


def _rank_margin(cos: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n_t = cos.shape[1]
    order = (-cos).argsort(axis=1).argsort(axis=1) + 1  # rank of each topic per page (1 = best)
    top2 = np.sort(cos, axis=1)[:, ::-1]
    second = top2[:, 1:2] if n_t > 1 else np.zeros_like(top2[:, :1])
    best_other = np.where(cos >= top2[:, :1], second, top2[:, :1])
    return 1.0 / order, cos - best_other


def _unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def pair_features(topic_texts: list[str], page_texts: list[str], *, contexts: list[str] | None = None,
                  topic_embeddings: np.ndarray | None = None, context_embeddings: np.ndarray | None = None,
                  chunk_embeddings: list[np.ndarray] | None = None) -> Scored:
    """Features for every (page, topic) pair. Pages must be in reading order (neighbours matter)."""
    n_p, n_t = len(page_texts), len(topic_texts)
    clean = [clean_topic(t) for t in topic_texts]
    page_chunks = [chunks(t) for t in page_texts]
    t_emb = topic_embeddings if topic_embeddings is not None else embed(clean)
    if context_embeddings is None:
        ctx = contexts or [""] * n_t
        c_emb = embed([f"{c_} — {ctx_}" if ctx_ else c_ for c_, ctx_ in zip(clean, ctx)])
    else:
        c_emb = context_embeddings
    if chunk_embeddings is None:
        flat = [c for cs in page_chunks for c in cs]
        flat_emb = embed(flat)
        chunk_embeddings, k = [], 0
        for cs in page_chunks:
            chunk_embeddings.append(flat_emb[k : k + len(cs)])
            k += len(cs)

    cos_max = np.zeros((n_p, n_t), dtype=np.float32)
    cos_mean = np.zeros((n_p, n_t), dtype=np.float32)
    cos_ctx = np.zeros((n_p, n_t), dtype=np.float32)
    best_chunk = np.zeros((n_p, n_t), dtype=np.int32)
    page_vec = np.zeros((n_p, t_emb.shape[1] if t_emb.size else 384), dtype=np.float32)
    for p, emb in enumerate(chunk_embeddings):
        if not len(emb):
            continue
        sims = emb @ t_emb.T
        cos_max[p], cos_mean[p], best_chunk[p] = sims.max(0), sims.mean(0), sims.argmax(0)
        cos_ctx[p] = (emb @ c_emb.T).max(0)
        page_vec[p] = _unit(emb.mean(0))

    cos_rank, cos_margin = _rank_margin(cos_max)
    mu, sd = cos_max.mean(0, keepdims=True), cos_max.std(0, keepdims=True) + 1e-6
    cos_doc_z = (cos_max - mu) / sd

    # the page together with its neighbours (½ weight each side) — a section's meaning
    window = page_vec.copy()
    window[1:] += 0.5 * page_vec[:-1]
    window[:-1] += 0.5 * page_vec[1:]
    cos_win = _unit(window) @ t_emb.T if n_p else np.zeros((0, n_t), dtype=np.float32)
    cos_win_rank, cos_win_margin = _rank_margin(cos_win)

    topic_terms = [_terms(t) for t in clean]
    page_terms = [Counter(_term_list(t)) for t in page_texts]  # term frequencies for BM25
    page_sets = [_terms(t) for t in page_texts]  # significant terms for coverage
    coverage = np.array([[len(tt & ps) / max(len(tt), 1) for tt in topic_terms] for ps in page_sets], dtype=np.float32)
    norm_pages = [f" {_norm(t)} " for t in page_texts]
    phrase = np.array([[float(f" {_norm(tt)} " in np_) if _norm(tt) else 0.0 for tt in clean]
                       for np_ in norm_pages], dtype=np.float32)
    bm25 = _bm25(topic_terms, page_terms)
    words = np.array([[math.log1p(len(t.split()))] * n_t for t in page_texts], dtype=np.float32)
    feats = np.stack([cos_max, cos_mean, cos_ctx, cos_rank, cos_margin, cos_doc_z, cos_win, cos_win_rank,
                      cos_win_margin, coverage, phrase, bm25, words], axis=-1)
    return Scored(feats.astype(np.float32), best_chunk, page_chunks)


def _term_list(text: str) -> list[str]:
    from app.services.knowledge import _stem

    return [_stem(w.lower()) for w in re.findall(r"[A-Za-z][A-Za-z0-9+#*\-]*", text) if len(w) >= 3]


def _bm25(topic_terms: list[set[str]], page_terms: list[Counter], k1: float = 1.2, b: float = 0.75) -> np.ndarray:
    n = len(page_terms)
    lengths = np.array([sum(c.values()) for c in page_terms], dtype=np.float32)
    avg = float(lengths.mean()) if n else 1.0
    df: Counter = Counter()
    for c in page_terms:
        df.update(set(c))
    out = np.zeros((n, len(topic_terms)), dtype=np.float32)
    for j, tt in enumerate(topic_terms):
        for i, c in enumerate(page_terms):
            s = 0.0
            for t in tt:
                f = c.get(t, 0)
                if f:
                    idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
                    s += idf * f * (k1 + 1) / (f + k1 * (1 - b + b * lengths[i] / max(avg, 1e-6)))
            out[i, j] = s
        top = out[:, j].max()
        if top > 0:
            out[:, j] /= top
    return out


class MappingScorer:
    """Trained boosted trees + isotonic calibration → probability that a page teaches a topic."""

    def __init__(self, directory: Path) -> None:
        import joblib
        import xgboost as xgb

        self.meta = json.loads((directory / "meta.json").read_text(encoding="utf-8"))
        self.booster = xgb.Booster()
        self.booster.load_model(str(directory / "model.json"))
        self.calibrator = joblib.load(directory / "calibrator.joblib")
        self.page_threshold = float(self.meta["page_threshold"])
        self.topic_threshold = float(self.meta.get("topic_threshold", self.page_threshold))
        self.version = self.meta.get("version", "unknown")

    def probabilities(self, feats: np.ndarray) -> np.ndarray:
        import xgboost as xgb

        flat = feats.reshape(-1, feats.shape[-1])
        raw = self.booster.predict(xgb.DMatrix(flat, feature_names=list(FEATURES)))
        return np.asarray(self.calibrator.predict(raw), dtype=np.float32).reshape(feats.shape[:-1])


@lru_cache(maxsize=1)
def get_mapping_scorer() -> MappingScorer | None:
    from app.core.config import get_settings

    path = Path(get_settings().MAPPING_MODEL_DIR)
    if not (path / "meta.json").exists():
        return None
    try:
        return MappingScorer(path)
    except Exception as exc:  # noqa: BLE001 — never break reading or linking because of a model file
        logger.warning("mapping scorer could not be loaded: %s", exc)
        return None
