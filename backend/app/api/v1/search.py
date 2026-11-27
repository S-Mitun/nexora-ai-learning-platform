"""11R search inside the student's materials by meaning (12R adds keyword search, fusion and reranking)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.providers.base import ProviderError
from app.vectors import search as vector_search

router = APIRouter()


@router.get("/search", summary="Passages of your materials that mean what you asked (with their pages)")
async def search(
    _: CurrentUser, db: UserDB,
    q: str = Query(min_length=2, max_length=500), k: int = Query(default=10, ge=1, le=50),
    material_id: UUID | None = None, topic_id: UUID | None = None,
) -> dict[str, Any]:
    q = " ".join(q.split())
    if len(q) < 2:
        raise AppError("QUERY_TOO_SHORT", "Type at least two characters.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    try:
        found = await vector_search.search(db, q, k=k,
                                           material_ids=[str(material_id)] if material_id else None,
                                           topic_ids=[str(topic_id)] if topic_id else None)
    except ProviderError as exc:
        raise AppError("SEARCH_BUSY", "Search is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    rows = found["results"]
    ids = sorted({r["material_id"] for r in rows})
    titles = {}
    if ids:
        mats = await db.select("materials", {"select": "id,title,kind", "id": f"in.({','.join(ids)})"})
        titles = {m["id"]: m for m in mats}
    return {"results": [{
        "material_id": r["material_id"], "title": (titles.get(r["material_id"]) or {}).get("title"),
        "kind": (titles.get(r["material_id"]) or {}).get("kind"), "page_from": r["page_from"], "page_to": r["page_to"],
        "text": r["text"][:600], "topic_ids": r.get("topic_ids") or [],
        "confirmed_topic_ids": r.get("verified_topic_ids") or [], "score": round(float(r["similarity"]), 3),
    } for r in rows]}
