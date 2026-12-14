"""A fast copy of the app's ranking (app.rag.retrieve: fuse, then no repeats) for tuning, plus the metrics.

`check_same_as_app` proves on real questions that this copy and the app give the same order, so what is tuned here is
what a student gets.
"""

from __future__ import annotations

import math
import re
from dataclasses import asdict, dataclass

import numpy as np

_WORDS = re.compile(r"\w+", re.UNICODE)
TOP_K = 10
DUPLICATE = 0.85


@dataclass(frozen=True)
class Params:
    rrf_k: float = 60
    candidates: int = 30
    w_meaning: float = 1.0
    w_words: float = 1.0
    mmr_lambda: float = 0.9
    rerank_depth: int = 0  # 0: no reranker
    rerank_weight: float = 0.0

    def as_dict(self) -> dict:
        return asdict(self)


CHAMPION = Params()  # 12R: the same settings for every language


class Overlap:
    """Word overlap (Jaccard) between passages, worked out when first asked for."""

    def __init__(self, passages: list[str]) -> None:
        self.bags = [set(_WORDS.findall(p.lower())) for p in passages]
        self.memo: dict[tuple[int, int], float] = {}

    def __call__(self, a: int, b: int) -> float:
        key = (a, b) if a < b else (b, a)
        if key not in self.memo:
            x, y = self.bags[a], self.bags[b]
            self.memo[key] = len(x & y) / len(x | y) if x and y else 0.0
        return self.memo[key]


def fused(lists: dict, p: Params, extra: dict | None = None) -> list[tuple[int, float]]:
    """Weighted reciprocal rank fusion. `extra`: the same question in English (second pair of lists, M4)."""
    score: dict[int, float] = {}
    sources = [(lists["meaning"], p.w_meaning), (lists["words"], p.w_words)]
    if extra is not None:
        sources += [(extra["meaning"], p.w_meaning), (extra["words"], p.w_words)]
    for rows, w in sources:
        for rank, (i, _) in enumerate(rows[: p.candidates], start=1):
            score[i] = score.get(i, 0.0) + w / (p.rrf_k + rank)
    return sorted(score.items(), key=lambda kv: (-kv[1], str(kv[0])))


def reranked(hits: list[tuple[int, float]], p: Params, scores: dict[int, float]) -> list[tuple[int, float]]:
    """Mix the fused order with the reranker's own 0 to 1 score over the first `rerank_depth` passages."""
    if not p.rerank_depth or not hits:
        return hits
    head, tail = hits[: p.rerank_depth], hits[p.rerank_depth:]
    top = head[0][1] or 1.0
    mixed = [(i, (1 - p.rerank_weight) * s / top + p.rerank_weight * scores.get(i, 0.0)) for i, s in head]
    floor = min(s for _, s in mixed)
    mixed.sort(key=lambda kv: (-kv[1], str(kv[0])))
    return mixed + [(i, min(floor, 0.0) - 1.0 + s) for i, s in tail]


def no_repeats(hits: list[tuple[int, float]], lam: float, overlap: Overlap, k: int = TOP_K) -> list[int]:
    if not hits:
        return []
    top = max(s for _, s in hits) or 1.0
    chosen: list[int] = []
    worst = {i: 0.0 for i, _ in hits}  # each passage's largest overlap with what is already chosen
    pool = list(hits)
    while pool and len(chosen) < k:
        at = max(range(len(pool)), key=lambda j: (lam * pool[j][1] / top - (1 - lam) * worst[pool[j][0]], -j))
        i, _ = pool.pop(at)
        if chosen and worst[i] >= DUPLICATE:
            continue
        chosen.append(i)
        for j, _ in pool:
            worst[j] = max(worst[j], overlap(i, j))
    return chosen


def ranking(lists: dict, p: Params, overlap: Overlap, rerank: dict[int, float] | None = None,
            extra: dict | None = None) -> list[int]:
    hits = fused(lists, p, extra)
    if rerank is not None:
        hits = reranked(hits, p, rerank)
    return no_repeats(hits, p.mmr_lambda, overlap)


def metrics(ranks: list[int | None]) -> dict:
    n = len(ranks) or 1
    return {"questions": len(ranks),
            **{f"recall@{k}": round(sum(1 for r in ranks if r and r <= k) / n, 4) for k in (1, 3, 5, 10)},
            "mrr": round(sum(1 / r for r in ranks if r) / n, 4),
            "ndcg@10": round(sum(1 / math.log2(r + 1) for r in ranks if r and r <= 10) / n, 4)}


def rank_of(order: list[int], gold: int) -> int | None:
    return order.index(gold) + 1 if gold in order else None


def ranks(cands: dict, p: Params, overlap: Overlap, rerank: list[dict[int, float]] | None = None) -> list[int | None]:
    return [rank_of(ranking(it["present"], p, overlap, rerank[n] if rerank else None), it["gold"])
            for n, it in enumerate(cands["items"])]


def paired_bootstrap(a: list[int | None], b: list[int | None], *, rounds: int = 5000, seed: int = 7) -> dict:
    """MRR(b) - MRR(a) on the same questions, with a 95 % interval and how often b is not better."""
    x = np.asarray([1 / r if r else 0.0 for r in a])
    y = np.asarray([1 / r if r else 0.0 for r in b])
    d = y - x
    rng = np.random.default_rng(seed)
    means = d[rng.integers(0, len(d), size=(rounds, len(d)))].mean(axis=1)
    return {"mrr_gain": round(float(d.mean()), 4), "low": round(float(np.quantile(means, 0.025)), 4),
            "high": round(float(np.quantile(means, 0.975)), 4), "p_not_better": round(float((means <= 0).mean()), 4)}


def check_same_as_app(cands: dict, p: Params, overlap: Overlap, n: int = 60) -> int:
    """The app's own fuse and mmr, on the same lists, must choose the same passages in the same order."""
    from app.rag import retrieve as rag

    same = 0
    for it in cands["items"][:n]:
        def rows(name: str, it: dict = it) -> list[dict]:
            return [{"chunk_id": str(i), "text": cands["passages"][i], "score": s}
                    for i, s in it["present"][name][: p.candidates]]

        hits = rag.fuse(rows("meaning"), rows("words"), k=p.rrf_k, w_meaning=p.w_meaning, w_words=p.w_words)
        app = [int(h["chunk_id"]) for h in rag.mmr(hits, TOP_K, lam=p.mmr_lambda)]
        same += app == ranking(it["present"], p, overlap)
    return same
