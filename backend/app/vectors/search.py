"""Meaning-based search over the student's own passages (11R; 12R adds keyword search, fusion and reranking)."""

from __future__ import annotations

from typing import Any

from app.vectors import spaces


async def search(db: Any, query: str, *, k: int = 10, material_ids: list[str] | None = None,
                 topic_ids: list[str] | None = None) -> dict[str, Any]:
    """Nearest child passages (RLS: only the caller's own, current versions, not in Trash)."""
    space = await spaces.active_space(db)
    if space is None:
        return {"space": None, "results": []}
    vector = await spaces.embedder(space).embed_query(query)
    rows = await db.rpc("match_chunks", {
        "p_query": spaces.to_pg(vector), "p_space": space["id"], "p_k": k,
        "p_material_ids": material_ids, "p_topic_ids": topic_ids})
    return {"space": space["key"], "results": rows or []}
