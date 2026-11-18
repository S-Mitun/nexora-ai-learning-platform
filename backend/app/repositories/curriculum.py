"""Subjects, syllabus versions/units/topics/outcomes and topic progress (RLS-scoped)."""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Any

from app.db.supabase import SupabaseRest

SUBJECT_COLUMNS = (
    "id,context_id,name,code,description,credits,color,position,catalog_subject_id,archived_at,created_at,updated_at"
)
VERSION_COLUMNS = (
    "id,subject_id,version_no,regulation,course_code,course_title,source,source_filename,is_active,created_at,"
    "lecture,tutorial,practical,credits,theory_hours,practical_hours"
)


async def list_subjects(
    db: SupabaseRest, context_id: uuid.UUID, include_archived: bool = False
) -> list[dict[str, Any]]:
    params = {"select": SUBJECT_COLUMNS, "context_id": f"eq.{context_id}", "order": "position,name"}
    if not include_archived:
        params["archived_at"] = "is.null"
    return await db.select("subjects", params)


async def get_subject(db: SupabaseRest, subject_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("subjects", {"select": SUBJECT_COLUMNS, "id": f"eq.{subject_id}"})


async def create_subject(db: SupabaseRest, context_id: uuid.UUID, values: dict[str, Any]) -> dict[str, Any]:
    existing = await list_subjects(db, context_id, include_archived=True)
    position = max((s["position"] for s in existing), default=-1) + 1
    rows = await db.insert("subjects", {"context_id": str(context_id), "position": position, **values})
    return rows[0]


async def update_subject(db: SupabaseRest, subject_id: uuid.UUID, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("subjects", values, {"id": f"eq.{subject_id}", "select": SUBJECT_COLUMNS})
    return rows[0] if rows else None


async def archive_subject(db: SupabaseRest, subject_id: uuid.UUID, archived: bool) -> dict[str, Any] | None:
    return await update_subject(db, subject_id, {"archived_at": datetime.now(UTC).isoformat() if archived else None})


async def overview(db: SupabaseRest, context_id: uuid.UUID) -> list[dict[str, Any]]:
    return await db.rpc("curriculum_overview", {"p_context_id": str(context_id)}) or []


async def versions(db: SupabaseRest, subject_id: uuid.UUID) -> list[dict[str, Any]]:
    return await db.select(
        "syllabus_versions", {"select": VERSION_COLUMNS, "subject_id": f"eq.{subject_id}", "order": "version_no.desc"}
    )


async def get_version(db: SupabaseRest, version_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("syllabus_versions", {"select": VERSION_COLUMNS, "id": f"eq.{version_id}"})


async def version_parts(db: SupabaseRest, version_id: uuid.UUID) -> tuple[list[dict], list[dict], list[dict]]:
    """Units, topics and outcomes of a version — three independent queries, sent at the same time."""
    units, topics, outcomes = await asyncio.gather(
        db.select(
            "syllabus_units",
            {"select": "id,number,title,hours,position,tools", "version_id": f"eq.{version_id}", "order": "position"},
        ),
        db.select(
            "syllabus_topics",
            {
                "select": "id,unit_id,parent_id,title,position,topic_progress(status)",
                "version_id": f"eq.{version_id}",
                "order": "position",
            },
        ),
        db.select(
            "course_outcomes",
            {"select": "id,code,description,level,position", "version_id": f"eq.{version_id}", "order": "position"},
        ),
    )
    return units, topics, outcomes


async def version_items(db: SupabaseRest, version_id: uuid.UUID) -> list[dict[str, Any]]:
    """Objectives, lab experiments, textbooks, references, web resources and tools of a version."""
    return await db.select(
        "syllabus_items",
        {"select": "id,kind,position,text,url", "version_id": f"eq.{version_id}", "order": "kind,position"},
    )


async def save_version(db: SupabaseRest, subject_id: uuid.UUID, payload: dict[str, Any]) -> dict[str, Any]:
    return await db.rpc("save_syllabus_version", {"p_subject_id": str(subject_id), "p_payload": payload})


async def activate_version(db: SupabaseRest, version_id: uuid.UUID) -> dict[str, Any]:
    return await db.rpc("activate_syllabus_version", {"p_version_id": str(version_id)})


async def get_topic(db: SupabaseRest, topic_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one(
        "syllabus_topics",
        {
            "select": "id,title,version_id,unit_id,parent_id,syllabus_versions(subject_id,is_active)",
            "id": f"eq.{topic_id}",
        },
    )


async def set_topic_progress(db: SupabaseRest, topic_id: uuid.UUID, status: str) -> dict[str, Any]:
    rows = await db.insert(
        "topic_progress", {"topic_id": str(topic_id), "status": status}, upsert=True, on_conflict="user_id,topic_id"
    )
    return rows[0]


async def context_vocabulary(db: SupabaseRest, context_id: uuid.UUID) -> list[str]:
    """Subject names + active-syllabus unit and topic titles of a context."""
    subjects = await list_subjects(db, context_id)
    terms = [s["name"] for s in subjects]
    if subjects:
        ids = ",".join(s["id"] for s in subjects)
        active = await db.select(
            "syllabus_versions", {"select": "id", "subject_id": f"in.({ids})", "is_active": "is.true"}
        )
        if active:
            vids = ",".join(v["id"] for v in active)
            terms += [
                u["title"] for u in await db.select("syllabus_units", {"select": "title", "version_id": f"in.({vids})"})
            ]
            terms += [
                t["title"]
                for t in await db.select("syllabus_topics", {"select": "title", "version_id": f"in.({vids})"})
            ]
    return terms


async def upsert_context_profile(db: SupabaseRest, context_id: uuid.UUID, terms: list[str]) -> None:
    await db.insert(
        "context_profiles",
        {"context_id": str(context_id), "terms": terms, "refreshed_at": datetime.now(UTC).isoformat()},
        upsert=True,
        on_conflict="context_id",
    )
