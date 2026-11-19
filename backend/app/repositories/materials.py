"""Materials, versions, topic mappings and mapping history (RLS-scoped)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from app.db.supabase import SupabaseRest

# Two foreign keys link materials and material_versions (version → material, material → current version), so
# every embed names its constraint; an ambiguous embed makes PostgREST answer HTTP 300 instead of rows.
VERSION_OWNER = "materials!material_versions_material_id_fkey"
MAPPING_OWNER = "materials!material_topic_mappings_material_id_fkey"

MATERIAL_COLUMNS = (
    "id,context_id,subject_id,title,description,kind,status,relevance_status,relevance_score,relevance_reason,"
    "relevance_checked_at,language,current_version_id,link_mode,"
    "deleted_at,created_at,updated_at,subjects(name),"
    "current:material_versions!materials_current_version_fk(id,version_no,original_filename,mime,size_bytes,page_count,created_at),"
    "material_topic_mappings(status)"
)
VERSION_COLUMNS = (
    "id,material_id,version_no,storage_path,original_filename,mime,size_bytes,sha256,page_count,created_at,"
    "rendition_path,rendition_status,rendition_engine,rendition_error,rendition_images"
)
MAPPING_COLUMNS = (
    "id,material_id,material_version_id,topic_id,syllabus_version_id,location_kind,location_from,location_to,method,"
    "confidence,status,note,verified_at,created_at,updated_at,reason,evidence,strength,"
    "syllabus_topics(title,syllabus_units(number,title)),syllabus_versions(version_no,subject_id,subjects(name))"
)


def now() -> str:
    return datetime.now(UTC).isoformat()


# ------------------------------------------------------------------------- materials
async def list_materials(
    db: SupabaseRest,
    context_id: uuid.UUID,
    *,
    trash: bool = False,
    subject_id: uuid.UUID | None = None,
    query: str | None = None,
) -> list[dict[str, Any]]:
    params = {
        "select": MATERIAL_COLUMNS,
        "context_id": f"eq.{context_id}",
        "order": "created_at.desc",
        "deleted_at": "not.is.null" if trash else "is.null",
    }
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if query:
        safe = query.replace(",", " ").replace("(", " ").replace(")", " ").replace("*", " ").strip()[:80]
        if safe:
            params["title"] = f"ilike.*{safe}*"
    return await db.select("materials", params)


async def get_material(db: SupabaseRest, material_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("materials", {"select": MATERIAL_COLUMNS, "id": f"eq.{material_id}"})


async def create_material(db: SupabaseRest, values: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("materials", values))[0]


async def update_material(db: SupabaseRest, material_id: uuid.UUID, values: dict[str, Any]) -> None:
    await db.update("materials", values, {"id": f"eq.{material_id}", "select": "id"})


async def delete_material_row(db: SupabaseRest, material_id: uuid.UUID) -> None:
    await db.delete("materials", {"id": f"eq.{material_id}"})


async def find_by_hash(db: SupabaseRest, sha256: str) -> list[dict[str, Any]]:
    return await db.select(
        "material_versions",
        {
            "select": f"id,material_id,version_no,{VERSION_OWNER}(id,title,deleted_at,context_id)",
            "sha256": f"eq.{sha256}",
        },
    )


# ------------------------------------------------------------------------- versions
async def versions(db: SupabaseRest, material_id: uuid.UUID) -> list[dict[str, Any]]:
    return await db.select(
        "material_versions", {"select": VERSION_COLUMNS, "material_id": f"eq.{material_id}", "order": "version_no.desc"}
    )


async def create_version(db: SupabaseRest, values: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("material_versions", values))[0]


# ------------------------------------------------------------------------- mappings
async def mappings(db: SupabaseRest, material_id: uuid.UUID) -> list[dict[str, Any]]:
    return await db.select(
        "material_topic_mappings",
        {"select": MAPPING_COLUMNS, "material_id": f"eq.{material_id}", "order": "created_at"},
    )


async def get_mapping(db: SupabaseRest, mapping_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("material_topic_mappings", {"select": MAPPING_COLUMNS, "id": f"eq.{mapping_id}"})


async def create_mapping(db: SupabaseRest, values: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("material_topic_mappings", values))[0]


async def update_mapping(db: SupabaseRest, mapping_id: uuid.UUID, values: dict[str, Any]) -> None:
    await db.update("material_topic_mappings", values, {"id": f"eq.{mapping_id}", "select": "id"})


async def update_mappings_for_material(
    db: SupabaseRest, material_id: uuid.UUID, values: dict[str, Any], extra: dict[str, str] | None = None
) -> list[dict[str, Any]]:
    return await db.update(
        "material_topic_mappings",
        values,
        {"material_id": f"eq.{material_id}", "select": "id,topic_id,status", **(extra or {})},
    )


async def delete_mapping(db: SupabaseRest, mapping_id: uuid.UUID) -> None:
    await db.delete("material_topic_mappings", {"id": f"eq.{mapping_id}"})


async def record_history(
    db: SupabaseRest,
    *,
    material_id: Any,
    action: str,
    mapping_id: Any = None,
    topic_id: Any = None,
    before: Any = None,
    after: Any = None,
) -> None:
    await db.insert(
        "material_mapping_history",
        {
            "material_id": str(material_id),
            "mapping_id": str(mapping_id) if mapping_id else None,
            "topic_id": str(topic_id) if topic_id else None,
            "action": action,
            "before": before,
            "after": after,
        },
    )


async def history(db: SupabaseRest, material_id: uuid.UUID) -> list[dict[str, Any]]:
    return await db.select(
        "material_mapping_history",
        {
            "select": "id,mapping_id,topic_id,action,before,after,created_at",
            "material_id": f"eq.{material_id}",
            "order": "created_at.desc",
            "limit": "50",
        },
    )


async def review_queue(db: SupabaseRest) -> list[dict[str, Any]]:
    return await db.select(
        "material_topic_mappings",
        {
            "select": MAPPING_COLUMNS + f",{MAPPING_OWNER}(id,title,context_id,deleted_at)",
            "status": "in.(suggested,needs_review)",
            "order": "created_at",
        },
    )


async def topic_mappings_for_subject(db: SupabaseRest, syllabus_version_id: str) -> list[dict[str, Any]]:
    return await db.select(
        "material_topic_mappings",
        {
            "select": "id,topic_id,status,location_kind,location_from,location_to,"
            f"{MAPPING_OWNER}(id,title,kind,deleted_at)",
            "syllabus_version_id": f"eq.{syllabus_version_id}",
            "status": "neq.rejected",
        },
    )


# ------------------------------------------------------------------------- aggregates
async def overview(db: SupabaseRest, context_id: uuid.UUID) -> dict[str, Any]:
    return await db.rpc("materials_overview", {"p_context_id": str(context_id)})


async def coverage(db: SupabaseRest, subject_id: uuid.UUID) -> list[dict[str, Any]]:
    return await db.rpc("topic_coverage", {"p_subject_id": str(subject_id)}) or []


async def mappings_for_topic(db: SupabaseRest, topic_id: uuid.UUID) -> list[dict[str, Any]]:
    """Non-rejected material links of one syllabus topic (for the topic knowledge view)."""
    return await db.select(
        "material_topic_mappings",
        {
            "select": "id,material_id,status,method,confidence,location_kind,location_from,location_to,"
            "reason,evidence,strength,"
            f"{MAPPING_OWNER}(id,title,kind,deleted_at)",
            "topic_id": f"eq.{topic_id}",
            "status": "neq.rejected",
        },
    )
