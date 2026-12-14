"""What Nexora deletes by itself (23R): only rules the student switched on, and never in the first 30 days after that.

* **Trash**: a file is deleted for good 30 days after it was put in Trash, and no sooner than 30 days after the rule
  was switched on. The rule cannot be switched on before its warning was shown.
* **Chats**: conversations that were not used for 6, 12 or 24 months.

The settings are read again when the job runs, and every file is checked once more just before it goes, so switching a
rule off or restoring a file always wins.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.errors import AppError
from app.materials.purge import delete_for_good
from app.repositories import materials as materials_repo

logger = logging.getLogger("nexora.privacy")

DAYS = 30
CHAT_MONTHS = (6, 12, 24)
COLUMNS = "trash_notice_seen_at,trash_purge_on_at,chat_keep_months,chat_keep_on_at"


def _when(value: Any) -> datetime | None:
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")) if value else None


async def settings(db: Any) -> dict[str, Any]:
    return await db.select_one("data_settings", {"select": COLUMNS}) or dict.fromkeys(COLUMNS.split(","))


def public(row: dict[str, Any]) -> dict[str, Any]:
    on = _when(row.get("trash_purge_on_at"))
    chats_on = _when(row.get("chat_keep_on_at"))
    return {"trash_notice_seen": bool(row.get("trash_notice_seen_at")), "trash_purge": on is not None,
            "trash_days": DAYS, "trash_starts_at": (on + timedelta(days=DAYS)).isoformat() if on else None,
            "chat_keep_months": row.get("chat_keep_months"),
            "chat_starts_at": (chats_on + timedelta(days=DAYS)).isoformat() if chats_on else None}


async def change(db: Any, *, trash_purge: bool | None, notice_seen: bool, chat_keep_months: int | None | str,
                 now: datetime | None = None) -> dict[str, Any]:
    """`chat_keep_months`: 6, 12 or 24 to delete unused chats, None to keep them, "same" to leave it as it is."""
    stamp = (now or datetime.now(UTC)).isoformat()
    row = await settings(db)
    values = {k: row.get(k) for k in COLUMNS.split(",")}
    if notice_seen and not values["trash_notice_seen_at"]:
        values["trash_notice_seen_at"] = stamp
    if trash_purge and not values["trash_purge_on_at"]:
        if not values["trash_notice_seen_at"]:
            raise AppError("READ_WARNING_FIRST", "Read what this does first, then switch it on.", 422)
        values["trash_purge_on_at"] = stamp
    elif trash_purge is False:
        values["trash_purge_on_at"] = None
    if chat_keep_months != "same" and chat_keep_months != values["chat_keep_months"]:
        values["chat_keep_months"] = chat_keep_months
        values["chat_keep_on_at"] = stamp if chat_keep_months else None  # a new choice starts its 30 days again
    rows = await db.insert("data_settings", values, upsert=True, on_conflict="user_id")
    return public(rows[0] if rows else values)


async def apply(db: Any, storage: Any, progress: Any, now: datetime | None = None) -> dict[str, int]:
    """The daily job for one student. Returns how many files and chats were deleted."""
    now = now or datetime.now(UTC)
    grace = now - timedelta(days=DAYS)
    await progress.stage("check your settings")
    row = await settings(db)
    trash_on, chats_on = _when(row.get("trash_purge_on_at")), _when(row.get("chat_keep_on_at"))
    await progress.stage("check your settings", "done")
    files = chats = 0

    await progress.stage("old files in Trash")
    if trash_on is not None and trash_on <= grace:
        old = await db.select("materials", {"select": "id,deleted_at", "deleted_at": f"lte.{grace.isoformat()}",
                                            "order": "deleted_at.asc", "limit": "200"})
        for m in old:
            fresh = await materials_repo.get_material(db, uuid.UUID(m["id"]))
            deleted = _when((fresh or {}).get("deleted_at"))
            if deleted is None or deleted > grace:
                continue  # restored a moment ago
            await delete_for_good(db, storage, uuid.UUID(m["id"]))
            files += 1
    await progress.stage("old files in Trash", "done", note=f"{files} deleted")

    await progress.stage("old chats")
    months = row.get("chat_keep_months")
    if months in CHAT_MONTHS and chats_on is not None and chats_on <= grace:
        unused = now - timedelta(days=round(months * 30.44))
        chats = len(await db.delete("chat_sessions", {"updated_at": f"lte.{unused.isoformat()}"}))
    await progress.stage("old chats", "done", note=f"{chats} deleted")

    if files or chats:
        await db.insert("notifications", {
            "kind": "data_deleted", "title": "Old items deleted", "body": f"{files} files, {chats} chats",
            "link": "/settings/data", "data": {"files": files, "chats": chats}})
    return {"files": files, "chats": chats}
