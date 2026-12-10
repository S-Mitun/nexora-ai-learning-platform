"""Record the retrieval smoke set for CI (U1).

Takes 10 questions per language (en: SciQ, ta and te: IndicQA, the same sets as eval.py) and stores, for each one,
the two ranked candidate lists that production fuses: meaning search and keyword search (30 rows each, the real
scores). Passage text is NOT stored: each passage is kept as a bag of word ids (numbers given in order of first
sight), which is all `rag.mmr` needs to measure overlap. The datasets themselves stay outside git.

The file also stores the metrics the current code gets on it. `backend/tests/test_eval_smoke.py` replays the lists
through `app.rag.retrieve.fuse` and `mmr` on every CI run and fails if recall@10 or MRR drops by more than 0.02.

Run (needs the cached vectors from ml/embedding_eval, no download):
  PYTHONUTF8=1 python -I ml/retrieval_eval/record_smoke.py
"""

from __future__ import annotations

import asyncio
import gzip
import importlib.util
import json
import re
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "backend"))
_spec = importlib.util.spec_from_file_location("retrieval_eval_main", HERE / "eval.py")
ev = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ev)  # type: ignore[union-attr]

from app.providers.embeddings import LocalEmbeddings  # noqa: E402
from app.rag.terms import keyword_terms  # noqa: E402

OUT = HERE / "smoke.json.gz"
PER_LANG = 10
_WORDS = re.compile(r"\w+", re.UNICODE)


def pick(n_questions: int) -> list[int]:
    step = max(1, n_questions // PER_LANG)
    return list(range(0, step * PER_LANG, step))[:PER_LANG]


def replay(item: dict) -> dict[str, int | None]:
    """Ranks of the gold passage for each method, using the code as it is now."""
    from app.rag import retrieve as rag

    dense = [{**r, "text": r["w"]} for r in item["meaning"]]
    words = [{**r, "text": r["w"]} for r in item["words"]]
    fused = rag.fuse(dense, words)
    found = {"meaning": dense, "words": words, "hybrid": fused, "hybrid+mmr": rag.mmr(fused, 10)}
    return {m: ev.rank_of(res, {item["gold"]}) for m, res in found.items()}


def metrics(items: list[dict]) -> dict:
    ranks: dict[str, list] = {}
    for it in items:
        for m, r in replay(it).items():
            ranks.setdefault(m, []).append(r)
    return {m: ev.summarise(r) for m, r in ranks.items()}


async def main() -> None:
    model = LocalEmbeddings(model="intfloat/multilingual-e5-small", dim=384)
    sets = {"en": ev.sciq(300), "ta": ev.indicqa("ta", 70, 300), "te": ev.indicqa("te", 70, 300)}
    out: dict = {"stage": "U1", "space": ev.SPACE_KEY, "per_language": PER_LANG, "items": {}, "metrics": {}}
    for lang, d in sets.items():
        passages = d["passages"]
        pv = await ev.ee.embed(model, ev.MODEL, passages, "passage")
        qv = await ev.ee.embed(model, ev.MODEL, [q for q, _ in d["questions"]], "query")
        everything = np.ones(len(passages), dtype=bool)
        vocab: dict[str, int] = {}

        def ids(text: str, vocab: dict[str, int] = vocab) -> str:
            bag = {vocab.setdefault(w, len(vocab)) for w in _WORDS.findall(text.lower())}
            return " ".join(map(str, sorted(bag)))  # mmr only needs the set of words

        items = []
        for i in pick(len(d["questions"])):
            question, gold = d["questions"][i]
            terms = keyword_terms(question)
            found = ev.search(qv[i], terms, pv, passages, everything)
            items.append({
                "gold": str(gold),
                "meaning": [{"chunk_id": r["chunk_id"], "score": round(r["score"], 6), "w": ids(r["text"])}
                            for r in found["meaning"]],
                "words": [{"chunk_id": r["chunk_id"], "score": r["score"], "w": ids(r["text"])}
                          for r in found["words"]],
            })
        out["items"][lang] = items
        out["metrics"][lang] = metrics(items)
        print(lang, json.dumps(out["metrics"][lang]), flush=True)
    raw = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    OUT.write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    asyncio.run(main())
