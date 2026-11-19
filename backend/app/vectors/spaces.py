"""Embedding spaces: one model + dimension each, exactly one active (chosen by ml/embedding_eval).

Vectors of different spaces are never compared. Changing the active space makes every passage "not yet embedded" in
the new space; the worker's sweep re-embeds them in the background (the old vectors stay until then, unused).
"""

from __future__ import annotations

import time
from typing import Any

from app.providers.embeddings import GeminiEmbeddings, LocalEmbeddings

_CACHE: dict[str, Any] = {"at": 0.0, "space": None}
TTL_SECONDS = 60.0
_LOCAL: dict[str, LocalEmbeddings] = {}


async def active_space(db: Any, *, fresh: bool = False) -> dict[str, Any] | None:
    """{id, key, provider, model, dim} of the active space (cached for a minute), or None."""
    if not fresh and time.monotonic() - _CACHE["at"] < TTL_SECONDS:
        return _CACHE["space"]
    rows = await db.select("embedding_spaces", {"select": "id,key,provider,model,dim", "is_active": "is.true"})
    _CACHE.update(at=time.monotonic(), space=rows[0] if rows else None)
    return _CACHE["space"]


def forget() -> None:
    _CACHE.update(at=0.0, space=None)


def embedder(space: dict[str, Any]) -> GeminiEmbeddings | LocalEmbeddings:
    """The provider that produces vectors of this space (the local model is loaded once per process)."""
    from app.core.config import get_settings

    if space["provider"] == "gemini":
        s = get_settings()
        key = s.GEMINI_API_KEY.get_secret_value() if s.GEMINI_API_KEY else None
        return GeminiEmbeddings(key, model=space["model"], dim=space["dim"], base_url=s.GEMINI_BASE_URL)
    if space["model"] not in _LOCAL:
        _LOCAL[space["model"]] = LocalEmbeddings(model=space["model"], dim=space["dim"])
    return _LOCAL[space["model"]]


def to_pg(vector: list[float]) -> str:
    """pgvector's text form."""
    return "[" + ",".join(f"{v:.6f}" for v in vector) + "]"


def from_pg(value: Any) -> list[float]:
    if isinstance(value, list):
        return [float(v) for v in value]
    return [float(v) for v in str(value).strip("[]").split(",") if v.strip()]
