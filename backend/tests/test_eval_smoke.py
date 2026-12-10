"""Retrieval smoke gate (U1): replay recorded search candidates through today's fusion and MMR code.

The candidate lists were recorded by ml/retrieval_eval/record_smoke.py (10 questions each in en, ta, te). No model
and no dataset is needed here, so this runs in CI on every push. It fails when a change to app/rag/retrieve.py drops
recall@10 or MRR by more than 0.02 against the recorded numbers.
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path

import pytest

from app.rag import retrieve as rag

SMOKE = Path(__file__).resolve().parents[2] / "ml" / "retrieval_eval" / "smoke.json.gz"
TOLERANCE = 0.02


def _load() -> dict:
    return json.loads(gzip.decompress(SMOKE.read_bytes()).decode("utf-8"))


def _rank(results: list[dict], gold: str) -> int | None:
    return next((i for i, r in enumerate(results, start=1) if r["chunk_id"] == gold), None)


def _summary(ranks: list[int | None]) -> dict[str, float]:
    n = len(ranks) or 1
    return {"recall@10": sum(1 for r in ranks if r and r <= 10) / n,
            "mrr": sum(1 / r for r in ranks if r) / n}


def _replay(items: list[dict]) -> dict[str, dict[str, float]]:
    ranks: dict[str, list[int | None]] = {"hybrid": [], "hybrid+mmr": []}
    for it in items:
        dense = [{**r, "text": r["w"]} for r in it["meaning"]]
        words = [{**r, "text": r["w"]} for r in it["words"]]
        fused = rag.fuse(dense, words)
        ranks["hybrid"].append(_rank(fused, it["gold"]))
        ranks["hybrid+mmr"].append(_rank(rag.mmr(fused, 10), it["gold"]))
    return {m: _summary(r) for m, r in ranks.items()}


def test_smoke_file_is_complete() -> None:
    data = _load()
    assert set(data["items"]) == {"en", "ta", "te"}
    assert sum(len(v) for v in data["items"].values()) == 30
    for items in data["items"].values():
        for it in items:
            assert it["meaning"], "every question has meaning candidates"
            assert all("text" not in r for r in it["meaning"] + it["words"]), "no passage text is stored"


@pytest.mark.parametrize("lang", ["en", "ta", "te"])
def test_fusion_does_not_get_worse(lang: str) -> None:
    data = _load()
    now = _replay(data["items"][lang])
    for method in ("hybrid", "hybrid+mmr"):
        recorded = data["metrics"][lang][method]
        for metric in ("recall@10", "mrr"):
            assert now[method][metric] >= recorded[metric] - TOLERANCE, (
                f"{lang} {method} {metric}: {now[method][metric]:.3f} < recorded {recorded[metric]:.3f}")


def test_model_registry_is_consistent() -> None:
    root = Path(__file__).resolve().parents[2]
    reg = json.loads((root / "ml" / "registry.json").read_text(encoding="utf-8"))
    allowed = set(reg["rules"]["statuses"])
    champions: dict[str, int] = {}
    for entry in reg["components"]:
        assert entry["status"] in allowed, entry["component"]
        if entry["report"]:
            assert (root / entry["report"]).exists(), entry["report"]
        if entry["status"] == "champion":
            champions[entry["component"]] = champions.get(entry["component"], 0) + 1
            assert entry["metrics"], f"{entry['component']}: a champion needs its numbers"
    assert all(n == 1 for n in champions.values()), "one champion per component"
