"""Find the passages of the student's materials that answer a question (12R).

1. **Two searches at once** — by meaning (vectors, `match_chunks_scoped`) and by words (pgroonga, `keyword_chunks`).
   Meaning finds paraphrases and other languages; words find exact names, formulas and codes that meaning blurs.
2. **Fusion** — Reciprocal Rank Fusion: a passage ranked high by either search rises; one found by both rises most.
   Ranks are combined, not raw scores (the two scores are on different scales).
3. **No repeats** — Maximal Marginal Relevance drops passages that say the same thing as one already chosen
   (the same slide in two versions or two copies of a file).
4. **Scope follows the syllabus** — with a topic: first the pages the student *confirmed* for that topic, then pages
   only *suggested* for it, then the whole subject, then the whole library (the active workspace only, never another
   level's materials). In `auto` scope it widens only when the narrower scope has no real evidence, and says so.
5. **Evidence gate** — the best meaning score is compared with a threshold calibrated on the evaluation set
   (ml/retrieval_eval/report.json): "strong", "some" or "none". 13R answers from your materials only with evidence.
"""

from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass
from typing import Any

from app.rag.terms import keyword_terms, matches
from app.vectors import spaces

RRF_K = 60  # the usual constant: rank 1 → 1/61, rank 10 → 1/70
CANDIDATES = 30  # per search, before fusion
MMR_LAMBDA = 0.9  # 1 = relevance only, 0 = variety only (eval: more variety only lowered MRR)
DUPLICATE = 0.85  # word overlap above which two passages count as the same text

# Calibrated in ml/retrieval_eval (per embedding space), see report.json → evidence_threshold:
# gate = best meaning score + coverage_weight × keyword coverage; ≥ `some` → evidence; ≥ `strong` → strong.
# Without a calibration for the active space, keyword coverage alone decides.
EVIDENCE = {
    "local:intfloat/multilingual-e5-small:384": {"some": 0.93, "strong": 0.975, "coverage_weight": 0.15},
}
COVERAGE_SOME = 0.5  # keyword-only fallback: share of the question's words found in the best passage

SCOPES = ("auto", "topic", "subject", "library")
_WORDS = re.compile(r"\w+", re.UNICODE)


@dataclass(frozen=True)
class Level:
    name: str  # topic_confirmed | topic | subject | library | materials
    filters: dict[str, Any]


def fuse(dense: list[dict[str, Any]], keyword: list[dict[str, Any]], k: int = RRF_K) -> list[dict[str, Any]]:
    """Reciprocal Rank Fusion of the two ranked lists (by chunk id); keeps each search's rank and score."""
    out: dict[str, dict[str, Any]] = {}
    for source, rows in (("meaning", dense), ("words", keyword)):
        for rank, row in enumerate(rows, start=1):
            hit = out.setdefault(row["chunk_id"], {**row, "rrf": 0.0, "meaning_rank": None, "words_rank": None,
                                                   "meaning_score": None, "words_score": None})
            hit["rrf"] += 1.0 / (k + rank)
            hit[f"{source}_rank"] = rank
            hit[f"{source}_score"] = float(row.get("score") or 0.0)
    fused = sorted(out.values(), key=lambda h: (-h["rrf"], h["chunk_id"]))
    for h in fused:
        h["match"] = "both" if h["meaning_rank"] and h["words_rank"] else "meaning" if h["meaning_rank"] else "words"
    return fused


def _bag(text: str) -> set[str]:
    return set(_WORDS.findall(text.lower()))


def jaccard(a: set[str], b: set[str]) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


def mmr(hits: list[dict[str, Any]], k: int, lam: float = MMR_LAMBDA) -> list[dict[str, Any]]:
    """Relevant but not repetitive: each pick trades relevance (fused rank) against overlap with earlier picks."""
    if not hits:
        return []
    top = max(h["rrf"] for h in hits) or 1.0
    bags = {h["chunk_id"]: _bag(h.get("text") or "") for h in hits}
    chosen: list[dict[str, Any]] = []
    pool = list(hits)
    while pool and len(chosen) < k:
        def value(h: dict[str, Any]) -> float:
            overlap = max((jaccard(bags[h["chunk_id"]], bags[c["chunk_id"]]) for c in chosen), default=0.0)
            return lam * h["rrf"] / top - (1 - lam) * overlap

        best = max(pool, key=value)
        pool.remove(best)
        if any(jaccard(bags[best["chunk_id"]], bags[c["chunk_id"]]) >= DUPLICATE for c in chosen):
            continue  # the same text again (another copy or version): never shown twice
        chosen.append(best)
    return chosen


def coverage(hits: list[dict[str, Any]], terms: list[str]) -> float:
    """Largest share of the question's words found in one of these passages (0–1)."""
    if not hits or not terms:
        return 0.0
    return max(sum(1 for t in terms if matches(t, h.get("text") or "")) / len(terms) for h in hits)


def gate_score(best_meaning: float, word_coverage: float, weight: float) -> float:
    """Meaning score, nudged up when the passages also contain the question's words (calibrated weight)."""
    return best_meaning + weight * word_coverage


def evidence(hits: list[dict[str, Any]], terms: list[str], space_key: str | None) -> str:
    """strong | some | none — is there real support for the question in these passages?"""
    if not hits:
        return "none"
    cal = EVIDENCE.get(space_key or "")
    best = max((h["meaning_score"] for h in hits if h.get("meaning_score") is not None), default=None)
    cov = coverage(hits, terms)
    if cal and best is not None:
        score = gate_score(best, cov, cal["coverage_weight"])
        return "strong" if score >= cal["strong"] else "some" if score >= cal["some"] else "none"
    return "some" if cov >= COVERAGE_SOME else "none"


async def _topic(db: Any, topic_id: str) -> dict[str, Any] | None:
    row = await db.select_one("syllabus_topics", {
        "select": "id,title,version_id,syllabus_versions(subject_id,is_active)", "id": f"eq.{topic_id}"})
    if not row:
        return None
    version = row.get("syllabus_versions") or {}
    return {"id": row["id"], "title": row.get("title"), "subject_id": version.get("subject_id"),
            "current_syllabus": bool(version.get("is_active"))}


async def _active_context_id(db: Any) -> str | None:
    row = await db.select_one("academic_contexts", {"select": "id", "is_active": "is.true"})
    return row["id"] if row else None


def ladder(*, topic: dict[str, Any] | None, subject_id: str | None, material_ids: list[str] | None,
           scope: str) -> list[Level]:
    """The scopes to try, narrowest first. `auto` may widen; an explicit scope stays where it is."""
    if material_ids:  # files the student chose: exactly those (Row Level Security keeps them to their own)
        return [Level("materials", {"p_material_ids": material_ids, "p_context_id": None})]
    levels: list[Level] = []
    if topic:
        t = [topic["id"]]
        levels += [Level("topic_confirmed", {"p_topic_ids": t, "p_verified_only": True}),
                   Level("topic", {"p_topic_ids": t})]
    subject = subject_id or (topic or {}).get("subject_id")
    if subject:
        levels.append(Level("subject", {"p_subject_ids": [subject]}))
    levels.append(Level("library", {}))
    if scope == "auto":
        return levels
    wanted = {"topic": ("topic_confirmed", "topic"), "subject": ("subject",), "library": ("library",)}[scope]
    picked = [lv for lv in levels if lv.name in wanted]
    if scope == "topic" and picked:
        picked = [picked[-1]]  # an explicit topic scope means every page linked to the topic
    return picked  # empty: the scope asked for has no topic/subject — never silently search everything instead


async def _search_level(db: Any, level: Level, query_vec: str | None, space: dict[str, Any] | None,
                        terms: list[str], context_id: str | None) -> list[dict[str, Any]]:
    base = {"p_k": CANDIDATES, "p_context_id": context_id, "p_material_ids": None, "p_topic_ids": None,
            "p_subject_ids": None, "p_verified_only": False, **level.filters}

    async def dense() -> list[dict[str, Any]]:
        if query_vec is None or space is None:
            return []
        return await db.rpc("match_chunks_scoped", {**base, "p_query": query_vec, "p_space": space["id"]}) or []

    async def words() -> list[dict[str, Any]]:
        if not terms:
            return []
        return await db.rpc("keyword_chunks", {**base, "p_terms": terms}) or []

    d, w = await asyncio.gather(dense(), words())
    return fuse(d, w)


async def retrieve(db: Any, question: str, *, k: int = 8, topic_id: str | None = None, subject_id: str | None = None,
                   material_ids: list[str] | None = None, scope: str = "auto",
                   context_id: str | None = None) -> dict[str, Any]:
    """Passages for a question, with the scope that was searched and how strong the evidence is.
    `context_id`: the workspace to search (a saved chat keeps its own); default the active one."""
    if scope not in SCOPES:
        raise ValueError(f"unknown scope {scope!r}")
    question = " ".join(question.split())
    terms = keyword_terms(question)
    space = await spaces.active_space(db)
    topic, context_id, vector = await asyncio.gather(
        _topic(db, topic_id) if topic_id else asyncio.sleep(0, result=None),
        asyncio.sleep(0, result=context_id) if context_id else _active_context_id(db),
        spaces.embedder(space).embed_query(question) if space else asyncio.sleep(0, result=None))
    query_vec = spaces.to_pg(vector) if vector is not None else None
    levels = ladder(topic=topic, subject_id=subject_id, material_ids=material_ids, scope=scope)
    notes: list[str] = []
    if topic_id and topic is None:
        notes.append("topic_not_found")
    if topic and not topic["current_syllabus"]:
        notes.append("old_syllabus")  # the topic belongs to a syllabus version that is no longer the active one
    if not levels:
        notes.append("scope_unavailable")
    tried: list[str] = []
    picked: list[dict[str, Any]] = []
    strength = "none"
    for level in levels:
        tried.append(level.name)
        fused = await _search_level(db, level, query_vec, space, terms, context_id)
        picked = mmr(fused, k)
        strength = evidence(picked, terms, space["key"] if space else None)
        if strength != "none":
            break
    return {
        "results": [_public(h, i) for i, h in enumerate(picked, start=1)],
        "scope": tried[-1] if tried else scope, "tried": tried, "widened": len(tried) > 1, "evidence": strength,
        "space": space["key"] if space else None, "terms": terms, "notes": notes,
        "space_id": space["id"] if space else None, "query_vector": query_vec,  # reused for open passages (13R-K)
    }


def _public(h: dict[str, Any], rank: int) -> dict[str, Any]:
    return {
        "rank": rank, "chunk_id": h["chunk_id"], "parent_id": h.get("parent_id"), "material_id": h["material_id"],
        "title": h.get("title"), "kind": h.get("kind"), "subject_id": h.get("subject_id"),
        "page_from": h["page_from"], "page_to": h["page_to"], "text": h.get("text") or "",
        "topic_ids": h.get("topic_ids") or [], "confirmed_topic_ids": h.get("verified_topic_ids") or [],
        "match": h["match"], "meaning_score": None if h["meaning_score"] is None else round(h["meaning_score"], 3),
    }


async def open_passages(db: Any, found: dict[str, Any], *, k: int = 3) -> list[dict[str, Any]]:
    """Open-licence passages (Wikipedia, arXiv — 11R's shared corpus) that answer the same question, for Learning
    mode: cited as *open sources*, never as the student's materials. Only passages that pass the same calibrated
    evidence gate as the student's own passages are used."""
    if not found.get("query_vector") or not found.get("space_id"):
        return []
    rows = await db.rpc("match_open_chunks", {"p_query": found["query_vector"], "p_space": found["space_id"],
                                              "p_k": 8, "p_language": None}) or []
    out = []
    for r in rows:
        hit = {"meaning_score": float(r.get("similarity") or 0.0), "text": r.get("text") or ""}
        if evidence([hit], found.get("terms") or [], found.get("space")) != "none":
            out.append({"chunk_id": r["chunk_id"], "source": r.get("source"), "title": r.get("title"),
                        "url": r.get("url"), "license": r.get("license"), "text": r.get("text") or "",
                        "similarity": hit["meaning_score"]})
        if len(out) == k:
            break
    return out
