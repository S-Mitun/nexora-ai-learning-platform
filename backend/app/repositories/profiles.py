"""user_profiles data access (RLS-scoped to the caller)."""

from __future__ import annotations

import uuid
from typing import Any

from app.db.supabase import SupabaseRest

TABLE = "user_profiles"
COLUMNS = (
    "id,email,full_name,avatar_url,ui_language,ai_language,ai_level,ai_mode,onboarding_completed,"
    "created_at,updated_at"
)


async def get_profile(db: SupabaseRest, user_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one(TABLE, {"select": COLUMNS, "id": f"eq.{user_id}"})


async def update_profile(db: SupabaseRest, user_id: uuid.UUID, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update(TABLE, values, {"id": f"eq.{user_id}", "select": COLUMNS})
    return rows[0] if rows else None


LOOK = "text_size,density,reduce_motion,strong_focus"


async def get_appearance(db: SupabaseRest, user_id: uuid.UUID) -> dict[str, Any] | None:
    row = await db.select_one("appearance_settings", {"select": LOOK, "user_id": f"eq.{user_id}"})
    return {k: row[k] for k in LOOK.split(",")} if row else None


async def save_appearance(db: SupabaseRest, user_id: uuid.UUID, values: dict[str, Any]) -> dict[str, Any]:
    rows = await db.insert("appearance_settings", {"user_id": str(user_id), **values}, upsert=True,
                           on_conflict="user_id")
    return {k: rows[0][k] for k in LOOK.split(",")}
