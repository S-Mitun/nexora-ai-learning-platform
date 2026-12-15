"""notes / note_versions (RLS: the student's own rows only)."""

from __future__ import annotations

import re
from typing import Any

from app.db import filters

NOTE_LIST = "id,context_id,subject_id,topic_id,title,kind,format,language,pinned,created_at,updated_at"
NOTE_FULL = NOTE_LIST + ",body,sources"
VERSION_COLUMNS = "id,note_id,title,body,created_at"
KEEP_VERSIONS = 30  # older versions are pruned


def _escape_like(text: str) -> str:
    """Search words as literal text: LIKE wildcards escaped; characters PostgREST reads as filter syntax (, ( ) ")
    become spaces, so a search like "Banker's still finds the note."""
    text = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return text.translate(str.maketrans({",": " ", "(": " ", ")": " ", '"': " "}))


async def list_notes(db: Any, context_id: str, *, subject_id: str | None = None, topic_id: str | None = None,
                     kind: str | None = None, q: str | None = None, limit: int = 200,
                     unfiled: bool = False) -> list[dict[str, Any]]:
    """`unfiled`: with a subject, also the notes in no subject."""
    params = {"select": NOTE_LIST + ",body", "context_id": f"eq.{context_id}",
              "order": "pinned.desc,updated_at.desc", "limit": str(limit)}
    groups: list[str] = []  # `or` groups: all must hold
    if subject_id and unfiled:
        groups.append(filters.subject_group(subject_id))
    elif subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if topic_id:
        params["topic_id"] = f"eq.{topic_id}"
    if kind == "ai":
        params["kind"] = "in.(ai,answer)"
    elif kind == "mine":
        params["kind"] = "in.(mine,quick)"
    # every word somewhere in the title or the text, in any order ("1NF 3NF" finds "1NF … 2NF … 3NF")
    groups += [f"(title.ilike.*{w}*,body.ilike.*{w}*)" for w in _escape_like(q or "")[:100].split()[:8]]
    if len(groups) == 1:
        params["or"] = groups[0]
    elif groups:
        params["and"] = "(" + ",".join(f"or{g}" for g in groups) + ")"
    rows = await db.select("notes", params)
    for r in rows:  # the list shows a snippet, not the whole body
        r["snippet"] = plain_snippet(r.pop("body", "") or "")
    return rows


MARKUP_RE = re.compile(
    r"```[a-z]*|^\s{0,3}#{1,6}\s+|^\s*(?:[-*•]|\d+[.)])\s+|\*\*|__|`|\[(?:[MWRAS]\d+[,; ]*)+\]"
    r"|^\s*\|?[-:| ]{3,}\|?\s*$",
    re.MULTILINE,
)


def plain_snippet(body: str, limit: int = 200) -> str:
    """The note's first words as plain text: no "#", "**", list markers, code fences or [S1] citation marks."""
    text = MARKUP_RE.sub(" ", body).replace("|", " ")
    return " ".join(text.split())[:limit]


async def get_note(db: Any, note_id: str) -> dict[str, Any] | None:
    return await db.select_one("notes", {"select": NOTE_FULL, "id": f"eq.{note_id}"})


async def note_from_message(db: Any, message_id: str) -> dict[str, Any] | None:
    """The note an assistant answer was already saved as, if any."""
    return await db.select_one("notes", {"select": NOTE_FULL, "from_message": f"eq.{message_id}"})


async def create_note(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    rows = await db.insert("notes", values)
    return rows[0]


async def update_note(db: Any, note_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("notes", values, {"id": f"eq.{note_id}", "select": NOTE_FULL})
    return rows[0] if rows else None


async def delete_note(db: Any, note_id: str) -> None:
    await db.delete("notes", {"id": f"eq.{note_id}"})


async def versions(db: Any, note_id: str) -> list[dict[str, Any]]:
    return await db.select("note_versions", {"select": VERSION_COLUMNS, "note_id": f"eq.{note_id}",
                                             "order": "created_at.desc", "limit": str(KEEP_VERSIONS)})


async def save_version(db: Any, note: dict[str, Any]) -> None:
    """Keep what the note said before this change (the newest KEEP_VERSIONS are kept)."""
    await db.insert("note_versions", {"note_id": note["id"], "title": note["title"], "body": note["body"]})
    rows = await db.select("note_versions", {"select": "id", "note_id": f"eq.{note['id']}",
                                             "order": "created_at.desc", "offset": str(KEEP_VERSIONS),
                                             "limit": "50"})
    if rows:
        await db.delete("note_versions", {"id": f"in.({','.join(r['id'] for r in rows)})"})


async def ai_notes_today(db: Any, since_iso: str) -> int:
    rows = await db.select("notes", {"select": "id", "kind": "eq.ai", "created_at": f"gte.{since_iso}",
                                     "limit": "200"})
    return len(rows)


async def overview(db: Any, context_id: str) -> dict[str, Any]:
    """Counts for My Learning: all notes, AI-made (AI notes + saved answers), the student's own, and per subject."""
    rows = await db.select_all("notes", {"select": "subject_id,kind,updated_at", "context_id": f"eq.{context_id}"})
    per: dict[str | None, dict[str, Any]] = {}
    for r in rows:
        s = per.setdefault(r.get("subject_id"), {"subject_id": r.get("subject_id"), "notes": 0, "last_at": None})
        s["notes"] += 1
        s["last_at"] = max(filter(None, (s["last_at"], r.get("updated_at"))), default=None)
    ai = sum(1 for r in rows if r.get("kind") in ("ai", "answer"))
    return {"total": len(rows), "ai": ai, "mine": len(rows) - ai,
            "last_at": max((r["updated_at"] for r in rows if r.get("updated_at")), default=None),
            "subjects": sorted(per.values(), key=lambda s: -s["notes"])}
