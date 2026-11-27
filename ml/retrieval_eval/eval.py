"""12R retrieval evaluation: does hybrid search find the right passage, cite the right page, and know when it has
nothing?

Part A — public benchmarks (offline, same data as 11R's embedding evaluation):
  * English: SciQ test; Tamil/Telugu: IndicQA (SQuAD-v2 style, including its *unanswerable* questions).
  * Methods: meaning only · words only · hybrid (RRF) · hybrid + no-repeats (MMR) — Nexora's own code
    (app.rag.retrieve.fuse/mmr, app.rag.terms) on the active model's vectors. The keyword side mirrors the database:
    pgroonga `&@|` (any word; whole English words, inside Indian-script words) scored by match counts.
  * Metrics: recall@1/5/10, MRR, nDCG@10.
  * Evidence gate: for every answerable question we search twice — with its passage in the library ("present") and
    with that passage *and its whole source paragraph* removed ("absent"). The meaning-score threshold that best
    separates the two (balanced accuracy) becomes `some`; the score above which ≥95% are present becomes `strong`.
  * IndicQA's unanswerable questions are reported separately: they ask about a paragraph that is in the library but
    does not contain the answer, so retrieval *will* find related text — catching them is the 13R answer check's job.

Part B — the live deck (read-only, the owner's own passages and vectors as stored by 11R):
  hand-checked questions (deck_questions.json) → citation page accuracy @1/@3, and no-evidence on absent questions.

Only metrics are committed (report.json). Run:
  PYTHONUTF8=1 D:/anaconda/envs/nexora-ai/python.exe -I ml/retrieval_eval/eval.py
"""

from __future__ import annotations

import asyncio
import importlib.util
import json
import math
import random
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
_spec = importlib.util.spec_from_file_location("embedding_eval", ROOT / "ml/embedding_eval/eval.py")
ee = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ee)  # type: ignore[union-attr]

from app.documents.chunking import split_plain  # noqa: E402
from app.providers.embeddings import LocalEmbeddings  # noqa: E402
from app.rag import retrieve as rag  # noqa: E402
from app.rag.terms import keyword_terms, matches  # noqa: E402

OUT = Path(__file__).with_name("report.json")
DECK = Path(__file__).with_name("deck_questions.json")
MODEL = "multilingual-e5-small"  # the active space (11R); vectors are cached by the 11R run
SPACE_KEY = "local:intfloat/multilingual-e5-small:384"
CANDIDATES = rag.CANDIDATES


# ------------------------------------------------------------------------------------------------------ data
def indicqa(lang: str, contexts: int, questions: int) -> dict:
    """Same passages as ml/embedding_eval (so cached vectors are reused) + paragraph of each passage + unanswerables."""
    data = json.loads((ee.INDICQA / f"indicqa.{lang}.json").read_text(encoding="utf-8"))["data"]
    paragraphs = [p for article in data for p in article["paragraphs"]
                  if any(q["answers"] and q["answers"][0]["text"].strip() for q in p["qas"])]
    rng = random.Random(ee.SEED)
    rng.shuffle(paragraphs)
    paragraphs = paragraphs[:contexts]
    passages: list[str] = []
    group: list[int] = []
    qs: list[tuple[str, int]] = []
    unanswerable: list[tuple[str, int]] = []
    for pi, p in enumerate(paragraphs):
        spans = split_plain(p["context"])
        offset = len(passages)
        passages.extend(s[2] for s in spans)
        group.extend([pi] * len(spans))
        for q in p["qas"]:
            if not q["answers"] or not q["answers"][0]["text"].strip():
                if q["question"].strip():
                    unanswerable.append((q["question"].strip(), pi))
                continue
            at = q["answers"][0]["answer_start"]
            hit = next((i for i, (a, b, _) in enumerate(spans) if a <= at < b), None)
            if hit is not None and q["question"].strip():
                qs.append((q["question"].strip(), offset + hit))
    rng.shuffle(qs)
    return {"passages": passages, "questions": qs[:questions], "group": group, "unanswerable": unanswerable[:questions]}


def sciq(questions: int) -> dict:
    d = ee.sciq(questions)
    d["group"] = list(range(len(d["passages"])))  # one support paragraph per passage
    d["unanswerable"] = []
    return d


# ------------------------------------------------------------------------------------------------------ search
def word_scores(terms: list[str], passages: list[str]) -> np.ndarray:
    """Mirrors keyword_chunks: passages containing any term (pgroonga `&@|`), ranked by how many different question
    words they contain (longer words count more) × 1000 + how often the words occur (pgroonga_score)."""
    out = []
    for p in passages:
        counts = [matches(t, p) for t in terms]
        out.append(sum(len(t) for t, c in zip(terms, counts, strict=True) if c) * 1000 + sum(counts))
    return np.asarray(out, dtype=np.float64)


def rows(idx: np.ndarray, scores: np.ndarray, passages: list[str], keep: np.ndarray) -> list[dict]:
    out = []
    for i in idx:
        if keep[i]:
            out.append({"chunk_id": str(int(i)), "text": passages[i], "score": float(scores[i])})
        if len(out) == CANDIDATES:
            break
    return out


def search(qv: np.ndarray, terms: list[str], pv: np.ndarray, passages: list[str], keep: np.ndarray,
           wcache: np.ndarray | None = None) -> dict[str, list[dict]]:
    sims = pv @ qv
    dense = rows(np.argsort(-sims, kind="stable"), sims, passages, keep)
    ws = word_scores(terms, passages) if wcache is None else wcache
    order = [i for i in np.argsort(-ws, kind="stable") if ws[i] > 0]
    words = rows(np.asarray(order, dtype=int), ws, passages, keep) if order else []
    fused = rag.fuse(dense, words)
    return {"meaning": dense, "words": words, "hybrid": fused, "hybrid+mmr": rag.mmr(fused, 10)}


def rank_of(results: list[dict], gold: set[str]) -> int | None:
    return next((i for i, r in enumerate(results, start=1) if r["chunk_id"] in gold), None)


def summarise(ranks: list[int | None]) -> dict:
    n = len(ranks) or 1

    def at(k: int) -> float:
        return round(sum(1 for r in ranks if r and r <= k) / n, 4)

    return {"recall@1": at(1), "recall@5": at(5), "recall@10": at(10),
            "mrr": round(sum(1 / r for r in ranks if r) / n, 4),
            "ndcg@10": round(sum(1 / math.log2(r + 1) for r in ranks if r and r <= 10) / n, 4)}


def calibrate(present: list[float], absent: list[float]) -> dict:
    """`some`: best balanced accuracy; `strong`: lowest score with ≥95% present above it."""
    best = (0.0, 0.0)
    for t in np.arange(0.60, 1.40, 0.0025):
        tpr = float(np.mean([s >= t for s in present]))
        tnr = float(np.mean([s < t for s in absent]))
        if (tpr + tnr) / 2 > best[0]:
            best = ((tpr + tnr) / 2, float(t))
    some = round(best[1], 4)
    strong = some
    for t in np.arange(some, 1.40, 0.0025):
        above_p = sum(1 for s in present if s >= t)
        above_a = sum(1 for s in absent if s >= t)
        if above_p and above_p / (above_p + above_a) >= 0.95:
            strong = round(float(t), 4)
            break
    return {"some": some, "strong": strong, "balanced_accuracy": round(best[0], 4),
            "present_kept": round(float(np.mean([s >= some for s in present])), 4),
            "absent_caught": round(float(np.mean([s < some for s in absent])), 4)}


WEIGHTS = (0.0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4)


def gate_inputs(found: dict, terms: list[str]) -> tuple[float, float]:
    """What production's evidence gate sees: best meaning score, keyword coverage of the returned passages."""
    best = found["meaning"][0]["score"] if found["meaning"] else 0.0
    return best, rag.coverage(found["hybrid+mmr"], terms)


def gated(pairs: list[tuple[float, float]], weight: float) -> list[float]:
    return [rag.gate_score(b, c, weight) for b, c in pairs]


async def benchmark(model: LocalEmbeddings, sets: dict) -> dict:
    out: dict = {"methods": {}, "evidence": {}, "scores": {}}
    present: dict[str, list] = {}
    absent: dict[str, list] = {}
    unanswerable: dict[str, list] = {}
    for lang, d in sets.items():
        passages = d["passages"]
        pv = await ee.embed(model, MODEL, passages, "passage")
        qv = await ee.embed(model, MODEL, [q for q, _ in d["questions"]], "query")
        group = np.asarray(d["group"])
        ranks: dict[str, list] = {m: [] for m in ("meaning", "words", "hybrid", "hybrid+mmr")}
        everything = np.ones(len(passages), dtype=bool)
        present[lang], absent[lang] = [], []
        for (question, gold), v in zip(d["questions"], qv, strict=True):
            terms = keyword_terms(question)
            ws = word_scores(terms, passages)
            found = search(v, terms, pv, passages, everything, ws)
            for m, res in found.items():
                ranks[m].append(rank_of(res, {str(gold)}))
            present[lang].append(gate_inputs(found, terms))
            keep = group != group[gold]  # the answer's whole source paragraph is gone
            absent[lang].append(gate_inputs(search(v, terms, pv, passages, keep, ws), terms))
        out["methods"][lang] = {m: summarise(r) for m, r in ranks.items()}
        out["scores"][lang] = {"present_median": round(float(np.median([b for b, _ in present[lang]])), 4),
                               "absent_median": round(float(np.median([b for b, _ in absent[lang]])), 4)}
        if d["unanswerable"]:
            uv = await ee.embed(model, MODEL, [q for q, _ in d["unanswerable"]], "query")
            unanswerable[lang] = [gate_inputs(search(u, keyword_terms(q), pv, passages, everything), keyword_terms(q))
                                  for (q, _), u in zip(d["unanswerable"], uv, strict=True)]
        print(f"{lang}: {json.dumps(out['methods'][lang])}", flush=True)
    every_p = [x for v in present.values() for x in v]
    every_a = [x for v in absent.values() for x in v]
    search_w = {str(w): calibrate(gated(every_p, w), gated(every_a, w)) for w in WEIGHTS}
    # the smallest weight within 0.005 of the best: past that the curve is flat and a bigger weight only lets keyword
    # overlap decide more (fewer answerable questions keep their evidence)
    top = max(c["balanced_accuracy"] for c in search_w.values())
    weight = min(w for w in WEIGHTS if search_w[str(w)]["balanced_accuracy"] >= top - 0.005)
    pooled = {**search_w[str(weight)], "coverage_weight": weight}
    out["evidence"] = {lang: calibrate(gated(present[lang], weight), gated(absent[lang], weight)) for lang in present}
    out["evidence"]["pooled"] = pooled
    out["evidence"]["weight_search"] = {w: c["balanced_accuracy"] for w, c in search_w.items()}
    out["unanswerable"] = {lang: {"questions": len(v), "flagged_no_evidence": round(float(np.mean(
        [g < pooled["some"] for g in gated(v, weight)])), 4)} for lang, v in unanswerable.items()}
    return out


# ------------------------------------------------------------------------------------------------------ live deck
async def deck(model: LocalEmbeddings, gate: dict) -> dict:
    from app.core.config import get_settings
    from app.db.service_client import ScopedServiceRest, ServiceRest
    from app.vectors import spaces

    spec = json.loads(DECK.read_text(encoding="utf-8"))
    s = get_settings()
    svc = ServiceRest(s.SUPABASE_URL, s.SUPABASE_SECRET_KEY.get_secret_value())
    found = await svc.select("materials", {"select": "id,user_id,current_version_id", "deleted_at": "is.null",
                                           "title": f"ilike.*{spec['material_title_contains']}*", "limit": "1"})
    if not found:
        return {"skipped": "deck not found"}
    m = found[0]
    db = ScopedServiceRest(s.SUPABASE_URL, s.SUPABASE_SECRET_KEY.get_secret_value(), m["user_id"])
    space = (await db.select("embedding_spaces", {"select": "id,key", "is_active": "is.true"}))[0]
    chunks = await db.select_all("material_chunks", {
        "select": "id,page_from,page_to,text,chunk_embeddings(space_id,embedding)", "kind": "eq.child",
        "material_version_id": f"eq.{m['current_version_id']}"})
    chunks = [c for c in chunks if any(e["space_id"] == space["id"] for e in c["chunk_embeddings"])]
    passages = [c["text"] for c in chunks]
    pv = np.asarray([spaces.from_pg(next(e["embedding"] for e in c["chunk_embeddings"] if e["space_id"] == space["id"]))
                     for c in chunks], dtype=np.float32)
    keep = np.ones(len(chunks), dtype=bool)
    questions = spec["questions"]
    qv = np.asarray(await asyncio.to_thread(model._encode, model._prefix([q["q"] for q in questions], "query")),
                    dtype=np.float32)
    per: dict[str, dict] = {}
    for method in ("meaning", "words", "hybrid", "hybrid+mmr"):
        per[method] = {"at1": [], "at3": [], "rr": []}
    langs: dict[str, list] = {}
    absent_ok, absent_n, present_ok, present_n = 0, 0, 0, 0
    for q, v in zip(questions, qv, strict=True):
        terms = keyword_terms(q["q"])
        res = search(v, terms, pv, passages, keep)
        g = rag.gate_score(*gate_inputs(res, terms), gate["coverage_weight"])
        strength = "strong" if g >= gate["strong"] else "some" if g >= gate["some"] else "none"
        if q.get("absent"):
            absent_n += 1
            absent_ok += strength == "none"
            continue
        present_n += 1
        present_ok += strength != "none"
        gold = {str(i) for i, c in enumerate(chunks) if any(c["page_from"] <= p <= c["page_to"] for p in q["slides"])}
        for method, results in res.items():
            r = rank_of(results, gold)
            per[method]["at1"].append(bool(r and r <= 1))
            per[method]["at3"].append(bool(r and r <= 3))
            per[method]["rr"].append(1 / r if r else 0.0)
        r = rank_of(res["hybrid+mmr"], gold)
        langs.setdefault(q["lang"], []).append(bool(r and r <= 3))
    return {
        "passages": len(chunks), "questions": present_n, "absent_questions": absent_n,
        "citation_page_accuracy": {m: {"@1": round(float(np.mean(v["at1"])), 4),
                                       "@3": round(float(np.mean(v["at3"])), 4),
                                       "mrr": round(float(np.mean(v["rr"])), 4)} for m, v in per.items()},
        "hybrid+mmr_@3_by_language": {lang: round(float(np.mean(v)), 4) for lang, v in langs.items()},
        "evidence": {"answerable_with_evidence": round(present_ok / max(present_n, 1), 4),
                     "absent_flagged_none": round(absent_ok / max(absent_n, 1), 4)},
    }


async def main() -> None:
    model = LocalEmbeddings(model="intfloat/multilingual-e5-small", dim=384)
    sets = {"en": sciq(300), "ta": indicqa("ta", 70, 300), "te": indicqa("te", 70, 300)}
    bench = await benchmark(model, sets)
    gate = bench["evidence"]["pooled"]
    live = await deck(model, gate)
    print("deck:", json.dumps(live), flush=True)
    report = {
        "stage": "12R", "space": SPACE_KEY,
        "data": {lang: {"questions": len(d["questions"]), "passages": len(d["passages"])} for lang, d in sets.items()},
        "benchmark": bench, "deck": live,
        "evidence_threshold": {"some": gate["some"], "strong": gate["strong"],
                               "coverage_weight": gate["coverage_weight"],
                               "how": "gate = best meaning score + coverage_weight x keyword coverage of the returned "
                                      "passages; pooled en/ta/te, present vs. answer-paragraph-removed (best balanced "
                                      "accuracy); strong = lowest gate with >=95% of questions above it answerable"},
        "reranker": {"tried": False, "why": "bge-reranker-v2-m3 is a 1.1 GB download that needs your approval"},
    }
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT}")
    code = rag.EVIDENCE.get(SPACE_KEY, {})
    if any(code.get(x) != gate[x] for x in ("some", "strong", "coverage_weight")):
        print(f"NOTE: update app/rag/retrieve.py EVIDENCE[{SPACE_KEY!r}] to "
              f"{ {x: gate[x] for x in ('some', 'strong', 'coverage_weight')} }")


if __name__ == "__main__":
    asyncio.run(main())
