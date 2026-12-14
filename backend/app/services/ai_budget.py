"""The student's daily AI budget (U5): every AI limit of one day in one place.

Two layers, both reset at midnight in India:
* **Per activity** (unchanged since 13R-16R): questions, AI notes, tests and AI cards, counted from what was made.
* **Together**: the tokens the AI services really used for this student (`provider_usage`, append-only), over the
  assistant, notes, practice, cards, articles and everything else. The size is `AI_DAILY_TOKENS`.

Background articles stop earlier than the student does, so a night of articles never uses up the day's questions.
If today's use cannot be read, the activity limits still hold and the student is not stopped.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import refused

logger = logging.getLogger("nexora.budget")
IST = timedelta(hours=5, minutes=30)
READ_SECONDS = 3.0

# Per activity and day. Assistant: questions; notes: AI notes; practice: new tests; cards: AI cards.
DAILY = {"assistant": 150, "notes": 30, "practice": 30, "cards": 300}
WORDS = {"assistant": "questions", "notes": "AI notes", "practice": "tests", "cards": "AI cards"}
# Share of the daily tokens after which background articles wait for tomorrow.
BACKGROUND_SHARE = {"prepare": 0.6, "night": 0.4}


def today_start_utc(now: datetime | None = None) -> str:
    """Midnight in India, as a UTC timestamp."""
    now = now or datetime.now(UTC)
    local = (now + IST).replace(hour=0, minute=0, second=0, microsecond=0)
    return (local - IST).isoformat()


def resets_at(now: datetime | None = None) -> datetime:
    return datetime.fromisoformat(today_start_utc(now)) + timedelta(days=1)


def seconds_left(now: datetime | None = None) -> int:
    now = now or datetime.now(UTC)
    return max(1, int((resets_at(now) - now).total_seconds()))


def limit_reached(activity: str) -> AppError:
    """'Daily limit reached (30 tests). It resets at midnight.'"""
    return refused("DAILY_LIMIT", f"Daily limit reached ({DAILY[activity]} {WORDS[activity]}). It resets at midnight.",
                   seconds_left())


def budget_used() -> AppError:
    return refused("AI_BUDGET_USED", "You have used today's AI budget. It resets at midnight. "
                                     "Everything already made stays open.", seconds_left())


async def usage_today(db: Any) -> dict[str, Any] | None:
    """{tokens, calls, by_purpose: {purpose: {calls, tokens}}} since midnight, or None when it cannot be read."""
    since = today_start_utc()
    try:
        data = await asyncio.wait_for(db.rpc("ai_usage_since", {"p_since": since}), READ_SECONDS)
        return data if isinstance(data, dict) else None
    except PermissionError:  # a background job: no signed-in student, so the job's own rows are added up here
        return await _from_rows(db, since)
    except Exception as exc:  # noqa: BLE001 (see the module note)
        logger.warning("today's AI use could not be read: %s", type(exc).__name__)
        return None


async def _from_rows(db: Any, since: str) -> dict[str, Any] | None:
    try:
        rows = await db.select_all("provider_usage", {
            "select": "id,purpose,calls,input_tokens,output_tokens", "created_at": f"gte.{since}"}, cap=20_000)
    except Exception as exc:  # noqa: BLE001
        logger.warning("today's AI use could not be read: %s", type(exc).__name__)
        return None
    by: dict[str, dict[str, int]] = {}
    for r in rows:
        one = by.setdefault(r["purpose"], {"calls": 0, "tokens": 0})
        one["calls"] += int(r.get("calls") or 0)
        one["tokens"] += int(r.get("input_tokens") or 0) + int(r.get("output_tokens") or 0)
    return {"tokens": sum(v["tokens"] for v in by.values()), "calls": sum(v["calls"] for v in by.values()),
            "by_purpose": by}


async def check(db: Any, share: float = 1.0) -> None:
    """Refuse (429, plain words) when today's budget, or the given share of it, is used up."""
    used = await usage_today(db)
    if used is not None and int(used.get("tokens") or 0) >= get_settings().AI_DAILY_TOKENS * share:
        raise budget_used()


async def is_used_up(db: Any, share: float = 1.0) -> bool:
    try:
        await check(db, share)
    except AppError:
        return True
    return False
