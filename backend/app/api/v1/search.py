"""Search inside the student's materials (12R): by words and by meaning, fused, scoped to the syllabus."""

from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.providers.base import ProviderError
from app.rag import retrieve as rag

router = APIRouter()


@router.get("/search", summary="Passages of your materials that answer what you asked (with their pages)")
async def search(
    _: CurrentUser, db: UserDB,
    q: str = Query(min_length=2, max_length=500), k: int = Query(default=10, ge=1, le=30),
    material_id: UUID | None = None, topic_id: UUID | None = None, subject_id: UUID | None = None,
    scope: Literal["auto", "topic", "subject", "library"] = "auto",
) -> dict[str, Any]:
    q = " ".join(q.split())
    if len(q) < 2:
        raise AppError("QUERY_TOO_SHORT", "Type at least two characters.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    try:
        found = await rag.retrieve(db, q, k=k, topic_id=str(topic_id) if topic_id else None,
                                   subject_id=str(subject_id) if subject_id else None,
                                   material_ids=[str(material_id)] if material_id else None, scope=scope)
    except ProviderError as exc:
        raise AppError("SEARCH_BUSY", "Search is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    return {
        "results": [{**{k_: r[k_] for k_ in ("material_id", "title", "kind", "page_from", "page_to", "topic_ids",
                                             "confirmed_topic_ids", "match")},
                     "text": r["text"][:600], "score": r["meaning_score"]} for r in found["results"]],
        "scope": found["scope"], "widened": found["widened"], "evidence": found["evidence"],
        "notes": found["notes"], "terms": found["terms"],
    }
