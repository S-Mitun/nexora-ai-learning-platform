"""Search notes by words and by meaning (14R part 2).

Each note is split into passages (the same splitter as materials) and embedded in the active embedding space (11R).
A search runs both ways and fuses them (12R's Reciprocal Rank Fusion): a note that matches the words *and* the meaning
comes first; a note found only by meaning must be clearly related (similarity floor), so search never fills up with
loosely related notes. Notes changed since they were last embedded are embedded again just before a search, so a
search always sees what the notes say now.
"""

from __future__ import annotations

import logging
import statistics
from collections import OrderedDict
from typing import Any

from app.assistant.service import script_language
from app.documents.chunking import sha, split_plain
from app.providers.base import ProviderError
from app.rag import retrieve as rag
from app.vectors import spaces

logger = logging.getLogger("nexora.notes.search")

MAX_PIECES = 50  # passages per note
REFRESH_PER_SEARCH = 30  # stale notes embedded before one search
# When is a note found *only by meaning* shown? (Notes that match the words are always shown.) In the e5 space
# (multilingual-e5-small) every note scores ~0.73-0.83 for any query, and notes on one subject (say, five computer
# science notes) score close together, so a fixed cut-off fails. What marks a real match is how far it stands above
# the student's *other* notes for the same search:
#   shown when  similarity >= background + ABOVE_BACKGROUND  and  similarity >= best - NEAR_BEST
#   background = the median similarity of the student's notes for this search (TYPICAL_UNRELATED when fewer than
#                MIN_FOR_MEDIAN notes, where a median says little).
# Calibrated on 22 real searches (14R report): the right note found in every English search, no unrelated note
# shown for the CS notes, 2 extra hits on the mixed-subject set. Tamil/Telugu searches are translated to English first.
ABOVE_BACKGROUND = 0.03
NEAR_BEST = 0.03
MIN_FOR_MEDIAN = 4
TYPICAL_UNRELATED = 0.78


def fingerprint(note: dict[str, Any], space_id: int) -> str:
    return f"{space_id}:{sha((note.get('title') or '') + chr(10) + (note.get('body') or ''))[:24]}"


async def embed_note(db: Any, note: dict[str, Any], space: dict[str, Any]) -> None:
    """(Re)embed one note's passages in `space`."""
    text = f"{note.get('title') or ''}\n{note.get('body') or ''}".strip()
    pieces = [p[2].strip() for p in split_plain(text)]
    pieces = [p for p in pieces if p][:MAX_PIECES] or [note.get("title") or "note"]
    vectors = await spaces.embedder(space).embed_documents(pieces)
    await db.delete("note_chunks", {"note_id": f"eq.{note['id']}", "space_id": f"eq.{space['id']}"})
    await db.insert("note_chunks", [
        {"note_id": note["id"], "space_id": space["id"], "seq": i, "text": piece[:12000],
         "embedding": spaces.to_pg(vector)}
        for i, (piece, vector) in enumerate(zip(pieces, vectors, strict=True), start=1)])
    await db.update("notes", {"embedded": fingerprint(note, space["id"])}, {"id": f"eq.{note['id']}"})


async def refresh(db: Any, context_id: str, space: dict[str, Any]) -> int:
    """Embed the notes that are new or changed since they were last embedded (newest first)."""
    rows = await db.select_all("notes", {"select": "id,title,body,embedded", "context_id": f"eq.{context_id}",
                                         "order": "updated_at.desc"})
    stale = [r for r in rows if r.get("embedded") != fingerprint(r, space["id"])][:REFRESH_PER_SEARCH]
    for note in stale:
        await embed_note(db, note, space)
    return len(stale)


_ENGLISH: OrderedDict[str, str] = OrderedDict()  # Tamil/Telugu search -> English (saves the free translation quota)


async def in_english(q: str, sarvam: Any) -> str | None:
    """A Tamil/Telugu search in English (notes are mostly English, and the small model matches poorly across
    languages); None for an English search or when translation is unavailable."""
    script = script_language(q)
    if not script or not getattr(sarvam, "configured", False):
        return None
    if q not in _ENGLISH:
        try:
            _ENGLISH[q] = (await sarvam.translate(q, source=script, target="en-IN")).strip()
        except ProviderError as exc:
            logger.info("search translation skipped: %s", exc)
            return None
        while len(_ENGLISH) > 500:
            _ENGLISH.popitem(last=False)
    return _ENGLISH[q] or None


async def meaning_hits(db: Any, context_id: str, q: str, sarvam: Any = None, k: int = 50) -> list[dict[str, Any]]:
    """Notes ranked by meaning: [{"chunk_id": note_id, "score": similarity}] (best first); [] when unavailable.
    A Tamil/Telugu search also runs in English; each note keeps its better score."""
    space = await spaces.active_space(db)
    if space is None:
        return []
    try:
        await refresh(db, context_id, space)
        best: dict[str, float] = {}
        for text in filter(None, (q, await in_english(q, sarvam))):
            vector = await spaces.embedder(space).embed_query(text)
            rows = await db.rpc("match_notes", {"p_query": spaces.to_pg(vector), "p_space": space["id"],
                                                "p_context_id": context_id, "p_k": k}) or []
            for r in rows:
                best[r["note_id"]] = max(best.get(r["note_id"], -1.0), float(r["similarity"]))
    except Exception as exc:  # noqa: BLE001 — search by words still works
        logger.info("note search by meaning skipped: %s", exc)
        return []
    return [{"chunk_id": i, "score": s} for i, s in sorted(best.items(), key=lambda kv: -kv[1])]


def rank(notes: list[dict[str, Any]], word_ids: list[str], meaning: list[dict[str, Any]], k: int = 30
         ) -> list[dict[str, Any]]:
    """Fuse the two rankings over `notes` (the notes the filters allow). Each result gets `match`
    ("both" / "words" / "meaning"); pinned notes are not lifted above better matches."""
    by_id = {n["id"]: n for n in notes}
    words = [{"chunk_id": i, "score": 1.0} for i in word_ids if i in by_id]
    ranked = sorted(meaning, key=lambda m: -m["score"])  # all notes: "the next note" means any note, not just allowed
    related = related_by_meaning(ranked)
    fused = rag.fuse([m for m in ranked if m["chunk_id"] in by_id and m["chunk_id"] in related], words)
    return [{**by_id[h["chunk_id"]], "match": h["match"]} for h in fused[:k]]


def related_by_meaning(ranked: list[dict[str, Any]]) -> set[str]:
    """The notes clearly related in meaning (see the constants above); `ranked`: best first, all the student's
    notes in this workspace."""
    if not ranked:
        return set()
    scores = [m["score"] for m in ranked]
    background = statistics.median(scores) if len(scores) >= MIN_FOR_MEDIAN else TYPICAL_UNRELATED
    best = scores[0]
    return {m["chunk_id"] for m in ranked
            if m["score"] >= background + ABOVE_BACKGROUND and m["score"] >= best - NEAR_BEST}
