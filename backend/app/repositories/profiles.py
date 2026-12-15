"""user_profiles data access (RLS-scoped to the caller)."""

from __future__ import annotations

import uuid
from typing import Any

from app.assistant import modes
from app.core.errors import AppError
from app.db.newer import missing
from app.db.supabase import SupabaseRest

TABLE = "user_profiles"
COLUMNS = (
    "id,email,full_name,avatar_url,ui_language,ai_language,ai_level,ai_mode,onboarding_completed,"
    "created_at,updated_at"
)


async def get_profile(db: SupabaseRest, user_id: uuid.UUID) -> dict[str, Any] | None:
    return modes.shown(await db.select_one(TABLE, {"select": COLUMNS, "id": f"eq.{user_id}"}), "ai_mode")


async def update_profile(db: SupabaseRest, user_id: uuid.UUID, values: dict[str, Any]) -> dict[str, Any] | None:
    if "ai_mode" in values:
        values = {**values, "ai_mode": modes.canonical(values["ai_mode"])}
    try:
        rows = await db.update(TABLE, values, {"id": f"eq.{user_id}", "select": COLUMNS})
    except AppError as exc:
        if not missing(exc) or "ai_mode" not in values:
            raise
        # the database does not know the new mode names yet: it keeps the old ones (read back as the new ones)
        rows = await db.update(TABLE, modes.old_names(values, "ai_mode"), {"id": f"eq.{user_id}", "select": COLUMNS})
    return modes.shown(rows[0], "ai_mode") if rows else None
