"""The same question over the same pages gives the same saved answer (U5), instead of using the free AI allowance again.

The key is made of everything the answer depends on: the question, the pages that would be read (their text), the
level, the language, the answer mode and the chat's focus. When a page changes, or other pages are found, the key is
another one, so an outdated answer is never shown. Only a pointer to the student's own earlier message is kept
(`assistant_saved_answers`, RLS: own rows); deleting that chat deletes it too.

Never reused: follow-ups (they depend on the conversation), answers without the student's pages, stopped or unchecked
answers, and "ask again". With world knowledge an answer is reused for a day, because web pages change.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Any

from app.assistant import modes

logger = logging.getLogger("nexora.assistant.reuse")

WORLD_FRESH = timedelta(days=1)
GOOD = ("materials", "mixed")
MESSAGE = "id,content,grounding,evidence,scope,sources,related,asked_with,stopped,created_at"


def _question(text: str) -> str:
    """Case, spacing and the closing mark do not make it another question."""
    return re.sub(r"[\s?.!]+$", "", " ".join(text.lower().split()))


def key(question: str, pages: list[dict[str, Any]], session: dict[str, Any], level: str) -> str | None:
    """64 hex characters, or None when there are no pages of the student to tie the answer to."""
    if not pages:
        return None
    seen = sorted({(str(p.get("material_id")), int(p.get("page_from") or 0), int(p.get("page_to") or 0),
                    hashlib.sha256((p.get("text") or "").encode()).hexdigest()) for p in pages})
    parts = ["v1", _question(question), modes.canonical(session.get("mode")), level, session.get("language") or "en",
             str(session.get("context_id") or ""), str(session.get("subject_id") or ""),
             str(session.get("topic_id") or ""), sorted(map(str, session.get("material_ids") or [])), seen]
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()


async def find(db: Any, answer_key: str | None, mode: str) -> dict[str, Any] | None:
    """The saved answer for this key, or None. Trouble here only means the question is answered afresh."""
    if answer_key is None:
        return None
    try:
        saved = await db.select_one("assistant_saved_answers", {"select": "message_id",
                                                                "answer_key": f"eq.{answer_key}"})
        row = await db.select_one("chat_messages", {"select": MESSAGE, "id": f"eq.{saved['message_id']}",
                                                    "role": "eq.assistant"}) if saved else None
    except Exception as exc:  # noqa: BLE001
        logger.info("saved answer not looked up: %s", exc)
        return None
    if not row or row.get("stopped") or row.get("grounding") not in GOOD or not (row.get("content") or "").strip():
        return None
    if modes.canonical(mode) != modes.NOTES:
        made = datetime.fromisoformat(str(row["created_at"]).replace("Z", "+00:00"))
        if datetime.now(UTC) - made > WORLD_FRESH:
            return None
    return row


async def remember(db: Any, answer_key: str | None, message: dict[str, Any]) -> None:
    """Point the key at this checked answer (a newer answer to the same question replaces the pointer)."""
    if answer_key is None or message.get("grounding") not in GOOD or message.get("stopped"):
        return
    try:
        await db.insert("assistant_saved_answers", {"answer_key": answer_key, "message_id": message["id"]},
                        upsert=True, on_conflict="user_id,answer_key")
    except Exception as exc:  # noqa: BLE001 (the answer is shown and saved; only the shortcut is missing)
        logger.info("answer not remembered for reuse: %s", exc)
