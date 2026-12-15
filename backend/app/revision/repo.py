"""revision_cards / revision_reviews / revision_settings (RLS: the student's own rows only)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from app.core.errors import AppError
from app.db import filters
from app.db.newer import missing

CARD = ("id,context_id,subject_id,topic_id,note_id,origin,grounding,level,kind,front,back,sources,language,"
        "fingerprint,state,step,stability,difficulty,due,last_review,reps,lapses,suspended,created_at,updated_at")
REVIEW = ("id,card_id,rating,state_before,state_after,retrievability,stability,difficulty,interval_s,duration_ms,"
          "reviewed_at")
SETTINGS = "user_id,reminders_enabled,reminder_time,timezone,new_per_day,retention,last_reminded_on"
DEFAULT_SETTINGS = {"reminders_enabled": True, "reminder_time": "18:00:00", "timezone": "Asia/Kolkata",
                    "new_per_day": 20, "retention": 0.9, "last_reminded_on": None}


def _in(ids: list[str] | set[str]) -> str:
    return f"in.({','.join(sorted(set(ids)))})"


async def cards(db: Any, context_id: str, *, subject_id: str | None = None, topic_id: str | None = None,
                note_id: str | None = None, extra: dict[str, str] | None = None,
                unfiled: bool = False) -> list[dict[str, Any]]:
    """`unfiled`: with a subject, also the cards in no subject."""
    params = {"select": CARD, "context_id": f"eq.{context_id}", "order": "created_at.desc", **(extra or {}),
              **filters.subject(subject_id, unfiled=unfiled)}
    if topic_id:
        params["topic_id"] = f"eq.{topic_id}"
    if note_id:
        params["note_id"] = f"eq.{note_id}"
    try:
        return await db.select_all("revision_cards", {**params, "select": f"{CARD},section"}, cap=20_000)
    except AppError as exc:
        if not missing(exc):
            raise
        return await db.select_all("revision_cards", params, cap=20_000)  # no section column yet


async def get_card(db: Any, card_id: str) -> dict[str, Any] | None:
    return await db.select_one("revision_cards", {"select": CARD, "id": f"eq.{card_id}"})


async def insert_cards(db: Any, rows: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    """Insert; a card the student already has (same front) is not added twice. → (new rows, how many existed)."""
    if not rows:
        return [], 0
    found = await db.select("revision_cards", {"select": "fingerprint", "context_id": f"eq.{rows[0]['context_id']}",
                                               "fingerprint": _in([r["fingerprint"] for r in rows])})
    have = {r["fingerprint"] for r in found}
    new: dict[str, dict[str, Any]] = {}
    now = datetime.now(UTC).isoformat()
    for r in rows:
        if r["fingerprint"] not in have:  # a new card: due now, never studied
            new.setdefault(r["fingerprint"], {"state": 1, "step": 0, "reps": 0, "lapses": 0, "suspended": False,
                                              "due": now, **r})
    made = await _insert(db, list(new.values())) if new else []
    return made, len(rows) - len(made)


async def _insert(db: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    try:
        return await db.insert("revision_cards", rows)
    except AppError as exc:
        if not missing(exc) or not any("section" in r for r in rows):
            raise
        # the section column is not there yet: the cards must not be lost because of it
        return await db.insert("revision_cards", [{k: v for k, v in r.items() if k != "section"} for r in rows])


async def update_card(db: Any, card_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("revision_cards", values, {"id": f"eq.{card_id}", "select": CARD})
    return rows[0] if rows else None


async def delete_card(db: Any, card_id: str) -> None:
    await db.delete("revision_cards", {"id": f"eq.{card_id}"})


async def fronts(db: Any, context_id: str, subject_id: str | None, limit: int = 300) -> list[str]:
    params = {"select": "front", "context_id": f"eq.{context_id}", "order": "created_at.desc", "limit": str(limit)}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    return [r["front"] for r in await db.select("revision_cards", params)]


async def ai_cards_since(db: Any, context_id: str, since: str) -> int:
    rows = await db.select("revision_cards", {"select": "id", "context_id": f"eq.{context_id}", "origin": "eq.ai",
                                              "created_at": f"gte.{since}", "limit": "1000"})
    return len(rows)


async def add_review(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("revision_reviews", row))[0]


async def reviews(db: Any, *, since: str | None = None, card_ids: list[str] | None = None, limit: int = 5000,
                  before: str | None = None) -> list[dict[str, Any]]:
    """Reviews, newest first."""
    params = {"select": REVIEW, "order": "reviewed_at.desc", "limit": str(limit)}
    if since and before:
        params["and"] = f"(reviewed_at.gte.{since},reviewed_at.lt.{before})"
    elif since:
        params["reviewed_at"] = f"gte.{since}"
    elif before:
        params["reviewed_at"] = f"lt.{before}"
    if card_ids is not None:
        if not card_ids:
            return []
        params["card_id"] = _in(card_ids)
    return await db.select("revision_reviews", params)


async def settings(db: Any) -> dict[str, Any]:
    row = await db.select_one("revision_settings", {"select": SETTINGS})
    return {**DEFAULT_SETTINGS, **(row or {})}


async def save_settings(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    rows = await db.insert("revision_settings", values, upsert=True, on_conflict="user_id")
    return {**DEFAULT_SETTINGS, **(rows[0] if rows else values)}


async def ensure_settings(db: Any) -> None:
    """The first cards switch due reminders on (the student can turn them off in Settings › Notifications)."""
    if await db.select_one("revision_settings", {"select": "user_id"}) is None:
        await db.insert("revision_settings", {"reminders_enabled": True}, upsert=True, on_conflict="user_id")
