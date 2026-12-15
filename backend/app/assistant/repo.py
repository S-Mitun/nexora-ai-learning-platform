"""chat_sessions / chat_messages (RLS: the student's own rows only)."""

from __future__ import annotations

from typing import Any

from app.assistant import modes
from app.core.errors import AppError
from app.db.newer import missing
from app.services.ai_budget import today_start_utc

SESSION_COLUMNS = "id,context_id,title,mode,level,language,subject_id,topic_id,material_ids,created_at,updated_at"
MESSAGE_COLUMNS = ("id,session_id,role,content,grounding,evidence,scope,question,sources,asked_with,related,stopped,"
                   "created_at")


async def list_sessions(db: Any, context_id: str, limit: int = 100) -> list[dict[str, Any]]:
    rows = await db.select("chat_sessions", {"select": SESSION_COLUMNS, "context_id": f"eq.{context_id}",
                                             "order": "updated_at.desc", "limit": str(limit)})
    return [modes.shown(r) for r in rows]  # type: ignore[misc]


async def get_session(db: Any, session_id: str) -> dict[str, Any] | None:
    return modes.shown(await db.select_one("chat_sessions", {"select": SESSION_COLUMNS, "id": f"eq.{session_id}"}))


async def create_session(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    if "mode" in values:
        values = {**values, "mode": modes.canonical(values["mode"])}
    try:
        rows = await db.insert("chat_sessions", values)
    except AppError as exc:
        if not missing(exc) or "mode" not in values:
            raise
        rows = await db.insert("chat_sessions", modes.old_names(values))  # the new mode names are not allowed yet
    return modes.shown(rows[0])  # type: ignore[return-value]


async def update_session(db: Any, session_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    if "mode" in values:
        values = {**values, "mode": modes.canonical(values["mode"])}
    try:
        rows = await db.update("chat_sessions", values, {"id": f"eq.{session_id}", "select": SESSION_COLUMNS})
    except AppError as exc:
        if not missing(exc) or "mode" not in values:
            raise
        rows = await db.update("chat_sessions", modes.old_names(values),
                               {"id": f"eq.{session_id}", "select": SESSION_COLUMNS})
    return modes.shown(rows[0]) if rows else None


async def delete_session(db: Any, session_id: str) -> bool:
    return bool(await db.delete("chat_sessions", {"id": f"eq.{session_id}"}))


async def messages(db: Any, session_id: str, limit: int = 200) -> list[dict[str, Any]]:
    return await db.select("chat_messages", {"select": MESSAGE_COLUMNS, "session_id": f"eq.{session_id}",
                                             "order": "created_at.asc,id.asc", "limit": str(limit)})


async def add_message(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    rows = await db.insert("chat_messages", values)
    return rows[0]


async def questions_today(db: Any) -> int:
    rows = await db.select("chat_messages", {"select": "id", "role": "eq.user",
                                             "created_at": f"gte.{today_start_utc()}", "limit": "1000"})
    return len(rows)
