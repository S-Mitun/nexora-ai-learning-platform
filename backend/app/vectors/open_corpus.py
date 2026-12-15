"""Open-licence passages (Wikipedia, arXiv abstracts …) shared by every student, read-only for them (11R).

Topic articles already fetch these passages; keeping them — with their licence and link — in one shared, embedded table
means later stages (the AI tutor, notes, practice) can search open knowledge in the same embedding space as the
student's own materials. Nothing about the student is stored: only the public text, its title, link and licence.
Written with the server key (students cannot write to it).
"""

from __future__ import annotations

import logging
from typing import Any

from app.documents import chunking
from app.vectors import spaces

logger = logging.getLogger("nexora.vectors")
SOURCES = {"wikipedia", "wikibooks", "openstax", "arxiv", "ncert", "tn_scert"}


def _service():
    from app.core.config import get_settings
    from app.db.service_client import ServiceRest

    s = get_settings()
    if not s.SUPABASE_SECRET_KEY or not s.SUPABASE_URL:
        return None
    return ServiceRest(str(s.SUPABASE_URL), s.SUPABASE_SECRET_KEY.get_secret_value())


async def store(passages: list[dict[str, Any]], language: str = "en") -> int:
    """Save and embed open passages ({kind, title, url, license, text}, and for a book passage `book`:
    {board, class, subject, chapter, page}); returns how many new vectors were made.
    Best effort: a failure here never affects the article that fetched them."""
    db = _service()
    if db is None:
        return 0
    rows = []
    for p in passages:
        kind = {"paper": "arxiv"}.get(p.get("kind") or "", p.get("kind"))
        source = kind if kind in SOURCES else None
        text = (p.get("text") or "").strip()
        if not source or not text or not p.get("url") or not p.get("license"):
            continue
        rows.append({"source": source, "language": language, "title": str(p.get("title") or "")[:300],
                     "url": str(p["url"])[:1000], "license": str(p["license"])[:100], "text": text[:12000],
                     "text_sha": chunking.sha(text[:12000]), "book": p.get("book")})
    if not any(r["book"] for r in rows):  # the column is only sent when a book passage is stored
        for r in rows:
            del r["book"]
    # the same passage often serves several topics: one row per text (an upsert may not touch a row twice)
    rows = list({r["text_sha"]: r for r in rows}.values())
    if not rows:
        return 0
    try:
        await db.insert("open_chunks", rows, upsert=True, on_conflict="text_sha")
        space = await spaces.active_space(db)
        if space is None:
            return 0
        shas = [r["text_sha"] for r in rows]
        saved = []
        for start in range(0, len(shas), 50):
            saved += await db.select("open_chunks", {"select": "id,text,open_chunk_embeddings(space_id)",
                                                     "text_sha": f"in.({','.join(shas[start : start + 50])})"})
        todo = [r for r in saved if not any(e.get("space_id") == space["id"]
                                            for e in r.get("open_chunk_embeddings") or [])]
        if not todo:
            return 0
        vectors = await spaces.embedder(space).embed_documents([r["text"] for r in todo])
        await db.insert("open_chunk_embeddings", [
            {"chunk_id": r["id"], "space_id": space["id"], "embedding": spaces.to_pg(v)}
            for r, v in zip(todo, vectors, strict=True)])
        return len(todo)
    except Exception as exc:  # noqa: BLE001 — shared knowledge is a bonus, never a reason to fail
        logger.info("open passages not stored: %s", exc)
        return 0
