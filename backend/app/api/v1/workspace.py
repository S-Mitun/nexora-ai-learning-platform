"""Home and My Learning: real aggregates and the activity timeline of the active context."""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Query, status
from pydantic import BaseModel

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.repositories import academics as academics_repo
from app.repositories import curriculum as curriculum_repo
from app.repositories import events as events_repo
from app.services.academics import shape_context

router = APIRouter(prefix="/workspace")

EVENT_GROUPS = (
    "context",
    "subject",
    "syllabus",
    "topic",
    "material",
    "chat",
    "note",
    "practice",
    "revision",
    "lab",
    "visual",
    "map",
)


class Event(BaseModel):
    id: int
    event_type: str
    subject_id: UUID | None
    subject_name: str | None
    entity_type: str | None
    entity_id: UUID | None
    payload: dict[str, Any]
    occurred_at: datetime


def shape_event(row: dict[str, Any]) -> dict[str, Any]:
    subject = row.get("subjects")
    return {
        "id": row["id"],
        "event_type": row["event_type"],
        "subject_id": row.get("subject_id"),
        "subject_name": subject.get("name") if isinstance(subject, dict) else None,
        "entity_type": row.get("entity_type"),
        "entity_id": row.get("entity_id"),
        "payload": row.get("payload") or {},
        "occurred_at": row["occurred_at"],
    }


async def _active_context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Create an academic context first.", status.HTTP_409_CONFLICT)
    return ctx


@router.get("/home", summary="Home overview for the active academic context (genuine data only)")
async def home(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _active_context(db)
    context_id = UUID(ctx["id"])
    summary, recent, contexts, coverage = await asyncio.gather(  # independent: fetched at the same time
        events_repo.summary(db, context_id, days=366),  # a full year for the contribution calendar
        events_repo.timeline(db, context_id=context_id, limit=8),
        academics_repo.list_contexts(db),
        curriculum_repo.overview(db, context_id),
    )
    return {
        "context": shape_context(ctx),
        "summary": summary,
        "recent_activity": [shape_event(r) for r in recent],
        "curriculum": [
            {
                "subject_id": c["subject_id"],
                "name": c["name"],
                "has_syllabus": c.get("version_id") is not None,
                "regulation": c.get("regulation"),
                "units": c.get("units", 0),
                "topics": c.get("topics", 0),
                "completed": c.get("completed", 0),
                "in_progress": c.get("in_progress", 0),
            }
            for c in coverage
        ],
        "other_contexts": [
            {"id": c["id"], "title": c["title"], "archived": c.get("archived_at") is not None}
            for c in contexts
            if not c["is_active"]
        ],
    }


@router.get("/activity", summary="Paged activity timeline of the active context")
async def activity(
    _: CurrentUser,
    db: UserDB,
    limit: int = Query(default=20, ge=1, le=100),
    before: int | None = Query(default=None, ge=1, description="Return events older than this event id"),
    subject_id: UUID | None = None,
    group: str | None = Query(default=None, description="Event group, e.g. context, material, chat"),
) -> dict[str, Any]:
    if group is not None and group not in EVENT_GROUPS:
        raise AppError("INVALID_FILTER", f"Unknown activity group '{group}'.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    ctx = await _active_context(db)
    rows = await events_repo.timeline(
        db, context_id=UUID(ctx["id"]), limit=limit + 1, before_id=before, subject_id=subject_id, event_prefix=group
    )
    items = [shape_event(r) for r in rows[:limit]]
    return {"items": items, "next_before": items[-1]["id"] if len(rows) > limit and items else None}
