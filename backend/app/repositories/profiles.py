"""user_profiles data access (RLS-scoped to the caller)."""

from __future__ import annotations

import uuid
from typing import Any

from app.db.supabase import SupabaseRest

TABLE = "user_profiles"
COLUMNS = (
    "id,email,full_name,avatar_url,ui_language,ai_language,onboarding_completed,"
    "active_context_id,created_at,updated_at"
)


async def get_profile(db: SupabaseRest, user_id: uuid.UUID) -> dict[str, Any] | None:
    return await db.select_one(TABLE, {"select": COLUMNS, "id": f"eq.{user_id}"})


async def update_profile(db: SupabaseRest, user_id: uuid.UUID, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update(TABLE, values, {"id": f"eq.{user_id}", "select": COLUMNS})
    return rows[0] if rows else None
