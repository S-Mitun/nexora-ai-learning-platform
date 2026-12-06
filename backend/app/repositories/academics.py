"""Academic catalog, contexts, subjects and learning preferences (RLS-scoped)."""

from __future__ import annotations

import uuid
from typing import Any

from app.db.supabase import SupabaseRest

CONTEXT_SELECT = (
    "id,level_code,curriculum_id,custom_curriculum,programme_id,department_id,stream,term,institution,regulation,title,"
    "is_active,archived_at,created_at,updated_at,"
    "education_levels(name),curricula(code,name),programmes(code,name,term_kind),departments(code,name),"
    "subjects(count)"
)


# ----------------------------------------------------------------- catalog
async def catalog(db: SupabaseRest) -> dict[str, list[dict[str, Any]]]:
    return {
        "levels": await db.select("education_levels", {"select": "code,name,kind,sort", "order": "sort"}),
        "curricula": await db.select("curricula", {"select": "id,code,level_code,name,kind,region", "order": "name"}),
        "programmes": await db.select(
            "programmes", {"select": "id,code,level_code,name,term_kind,term_min,term_max,streams", "order": "name"}
        ),
        "departments": await db.select("departments", {"select": "id,programme_id,curriculum_id,code,name",
                                                       "order": "name"}),
    }


async def get_programme(db: SupabaseRest, programme_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("programmes", {"select": "*", "id": f"eq.{programme_id}"})


async def get_department(db: SupabaseRest, department_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("departments", {"select": "*", "id": f"eq.{department_id}"})


async def get_level(db: SupabaseRest, code: str) -> dict[str, Any] | None:
    return await db.select_one("education_levels", {"select": "*", "code": f"eq.{code}"})


async def get_curriculum(db: SupabaseRest, curriculum_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("curricula", {"select": "*", "id": f"eq.{curriculum_id}"})


async def programme_subjects(db: SupabaseRest, programme_id: uuid.UUID,
                             curriculum_id: uuid.UUID | None) -> list[dict[str, Any]]:
    """The current (not retired) official subjects of one board/university/exam for a programme (14R review)."""
    if curriculum_id is None:
        return []
    return await db.select(
        "catalog_subjects",
        {"select": "id,programme_id,department_id,stream,term_from,term_to,name,code,kind,source_id",
         "programme_id": f"eq.{programme_id}", "curriculum_id": f"eq.{curriculum_id}", "retired_at": "is.null",
         "order": "term_from.nullsfirst,name"},
    )


async def catalog_sources(db: SupabaseRest, ids: list[str]) -> list[dict[str, Any]]:
    """The official documents the given subjects were read from."""
    if not ids:
        return []
    return await db.select("catalog_sources", {
        "select": "id,title,url,academic_year,regulation,verified_on,note",
        "id": f"in.({','.join(sorted(set(ids)))})", "order": "title"})


# ----------------------------------------------------------------- contexts
async def list_contexts(db: SupabaseRest) -> list[dict[str, Any]]:
    return await db.select("academic_contexts", {"select": CONTEXT_SELECT, "order": "is_active.desc,created_at.desc"})


async def get_context(db: SupabaseRest, context_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one("academic_contexts", {"select": CONTEXT_SELECT, "id": f"eq.{context_id}"})


async def get_active_context(db: SupabaseRest) -> dict[str, Any] | None:
    return await db.select_one("academic_contexts", {"select": CONTEXT_SELECT, "is_active": "is.true"})


async def create_context(db: SupabaseRest, args: dict[str, Any]) -> dict[str, Any]:
    return await db.rpc("create_academic_context", args)


async def activate_context(db: SupabaseRest, context_id: uuid.UUID) -> dict[str, Any]:
    return await db.rpc("activate_academic_context", {"p_context_id": str(context_id)})


async def update_context(db: SupabaseRest, context_id: uuid.UUID, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("academic_contexts", values, {"id": f"eq.{context_id}", "select": "id"})
    return rows[0] if rows else None


async def list_subjects(db: SupabaseRest, context_id: uuid.UUID) -> list[dict[str, Any]]:
    return await db.select(
        "subjects",
        {"select": "id,context_id,name,code,catalog_subject_id,color,position,archived_at,created_at",
         "context_id": f"eq.{context_id}", "archived_at": "is.null", "order": "position,name"},
    )


# ----------------------------------------------------------------- preferences
PREF_COLUMNS = "reading_notes,practice_assessment,interactive_visual,updated_at"


async def get_preferences(db: SupabaseRest, user_id: uuid.UUID) -> dict[str, Any]:
    row = await db.select_one("learning_preferences", {"select": PREF_COLUMNS, "user_id": f"eq.{user_id}"})
    if row is None:  # created by the signup trigger; self-heal for accounts that predate it
        row = (await db.insert("learning_preferences", {"user_id": str(user_id)}))[0]
    return {k: row.get(k) for k in PREF_COLUMNS.split(",")}


async def update_preferences(db: SupabaseRest, user_id: uuid.UUID, values: dict[str, bool]) -> dict[str, Any]:
    rows = await db.insert(
        "learning_preferences", {"user_id": str(user_id), **values}, upsert=True, on_conflict="user_id"
    )
    return {k: rows[0][k] for k in PREF_COLUMNS.split(",")}
