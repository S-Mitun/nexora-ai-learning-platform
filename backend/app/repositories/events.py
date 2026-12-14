"""learning_events: append-only record of genuine activity (RLS: owner only)."""

from __future__ import annotations

import uuid
from typing import Any

from app.db.supabase import SupabaseRest

EVENT_COLUMNS = "id,context_id,subject_id,event_type,entity_type,entity_id,payload,occurred_at,subjects(name)"


async def log_event(
    db: SupabaseRest, *, context_id: uuid.UUID | str, event_type: str, subject_id: uuid.UUID | str | None = None,
    entity_type: str | None = None, entity_id: uuid.UUID | str | None = None, payload: dict[str, Any] | None = None,
) -> None:
    row: dict[str, Any] = {"context_id": str(context_id), "event_type": event_type, "payload": payload or {}}
    if subject_id:
        row["subject_id"] = str(subject_id)
    if entity_type:
        row["entity_type"] = entity_type
    if entity_id:
        row["entity_id"] = str(entity_id)
    await db.insert("learning_events", row)


async def timeline(
    db: SupabaseRest, *, context_id: uuid.UUID, limit: int = 20, before_id: int | None = None,
    subject_id: uuid.UUID | None = None, event_prefix: str | None = None, between: tuple[str, str] | None = None,
) -> list[dict[str, Any]]:
    params: dict[str, str] = {
        "select": EVENT_COLUMNS, "context_id": f"eq.{context_id}", "order": "id.desc", "limit": str(limit),
    }
    if before_id is not None:
        params["id"] = f"lt.{before_id}"
    if subject_id is not None:
        params["subject_id"] = f"eq.{subject_id}"
    if event_prefix:
        params["event_type"] = f"like.{event_prefix}.*"
    if between:  # [start, end) as UTC timestamps
        params["and"] = f"(occurred_at.gte.{between[0]},occurred_at.lt.{between[1]})"
    return await db.select("learning_events", params)


async def latest_subject(db: SupabaseRest, context_id: uuid.UUID) -> str | None:
    rows = await db.select("learning_events", {"select": "subject_id", "context_id": f"eq.{context_id}",
                                               "subject_id": "not.is.null", "order": "id.desc", "limit": "1"})
    return rows[0]["subject_id"] if rows else None


async def calendar(db: SupabaseRest, context_id: uuid.UUID, start: str, end: str) -> dict[str, Any]:
    """Events per day (India time) between two dates, the share of each activity group, and the years with activity."""
    return await db.rpc("activity_calendar", {"p_context_id": str(context_id), "p_from": start, "p_to": end})


async def summary(db: SupabaseRest, context_id: uuid.UUID, days: int = 84) -> dict[str, Any]:
    return await db.rpc("workspace_summary", {"p_context_id": str(context_id), "p_days": days})
