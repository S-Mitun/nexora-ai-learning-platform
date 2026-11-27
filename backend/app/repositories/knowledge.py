"""material_pages and topic_articles (RLS-scoped with the caller's JWT)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from app.db.supabase import SupabaseRest

PAGE_COLUMNS = "id,material_id,material_version_id,page_no,text,method,engine,language,injection_score"
ARTICLE_COLUMNS = "id,topic_id,language,level,status,content,sources,models,inputs_hash,error,started_at,generated_at"


async def page_count(db: SupabaseRest, version_id: str) -> int:
    rows = await db.select(
        "material_pages", {"select": "page_no", "material_version_id": f"eq.{version_id}", "limit": "1"}
    )
    return len(rows)


async def insert_pages(db: SupabaseRest, rows: list[dict[str, Any]]) -> None:
    for start in range(0, len(rows), 100):
        await db.insert("material_pages", rows[start : start + 100])


async def pages_for_versions(db: SupabaseRest, version_ids: list[str]) -> list[dict[str, Any]]:
    if not version_ids:
        return []
    return await db.select_all(
        "material_pages",
        {
            "select": PAGE_COLUMNS,
            "material_version_id": f"in.({','.join(version_ids)})",
            "order": "material_id,page_no",
        },
    )


async def subject_materials(db: SupabaseRest, subject_id: str) -> list[dict[str, Any]]:
    """Live (not trashed) materials of a subject with their current version."""
    return await db.select(
        "materials",
        {
            "select": "id,title,kind,status,current_version_id,"
            "current:material_versions!materials_current_version_fk(id,storage_path,mime,size_bytes,page_count)",
            "subject_id": f"eq.{subject_id}",
            "deleted_at": "is.null",
            "relevance_status": "neq.quarantined",  # off-topic files stay out of articles and answers
            "order": "created_at",
            "limit": "30",
        },
    )


async def get_article(
    db: SupabaseRest, topic_id: uuid.UUID, language: str, level: str = "moderate"
) -> dict[str, Any] | None:
    return await db.select_one(
        "topic_articles",
        {"select": ARTICLE_COLUMNS, "topic_id": f"eq.{topic_id}", "language": f"eq.{language}", "level": f"eq.{level}"},
    )


async def start_article(db: SupabaseRest, topic_id: uuid.UUID, language: str, level: str = "moderate") -> None:
    await db.insert(
        "topic_articles",
        {
            "topic_id": str(topic_id),
            "language": language,
            "level": level,
            "status": "generating",
            "error": None,
            "started_at": datetime.now(UTC).isoformat(),
        },
        upsert=True,
        on_conflict="topic_id,language,level",
    )


async def finish_article(
    db: SupabaseRest, topic_id: uuid.UUID, language: str, values: dict[str, Any], level: str = "moderate"
) -> None:
    await db.update(
        "topic_articles",
        values,
        {"topic_id": f"eq.{topic_id}", "language": f"eq.{language}", "level": f"eq.{level}", "select": "id"},
    )


# ------------------------------------------------------------------------------------------- open-source cache
async def get_sources(db: SupabaseRest, topic_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one(
        "topic_sources", {"select": "wiki,papers,fetched_at", "topic_id": f"eq.{topic_id}"}
    )


async def save_sources(db: SupabaseRest, topic_id: uuid.UUID, values: dict[str, Any]) -> None:
    await db.insert("topic_sources", {"topic_id": str(topic_id), **values}, upsert=True, on_conflict="topic_id")


# ------------------------------------------------------------------------------------------- pending citation checks
async def get_pending(db: SupabaseRest, topic_id: uuid.UUID, level: str) -> dict[str, Any] | None:
    """The English article with its citations still to be judged (13R-K) — never part of what the page reads."""
    return await db.select_one("topic_articles", {
        "select": "id,status,content,models,inputs_hash,pending", "topic_id": f"eq.{topic_id}",
        "language": "eq.en-IN", "level": f"eq.{level}"})


async def translations(db: SupabaseRest, topic_id: uuid.UUID, level: str) -> list[dict[str, Any]]:
    return await db.select("topic_articles", {"select": "language,status,inputs_hash", "topic_id": f"eq.{topic_id}",
                                              "level": f"eq.{level}", "language": "neq.en-IN"})
