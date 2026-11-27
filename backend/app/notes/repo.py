"""notes / note_versions (RLS: the student's own rows only)."""

from __future__ import annotations

from typing import Any

NOTE_LIST = "id,context_id,subject_id,topic_id,title,kind,format,language,pinned,created_at,updated_at"
NOTE_FULL = NOTE_LIST + ",body,sources"
VERSION_COLUMNS = "id,note_id,title,body,created_at"
KEEP_VERSIONS = 30  # older versions are pruned


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_").replace(",", " ").replace("(", " ") \
        .replace(")", " ")


async def list_notes(db: Any, context_id: str, *, subject_id: str | None = None, topic_id: str | None = None,
                     kind: str | None = None, q: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    params = {"select": NOTE_LIST + ",body", "context_id": f"eq.{context_id}",
              "order": "pinned.desc,updated_at.desc", "limit": str(limit)}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if topic_id:
        params["topic_id"] = f"eq.{topic_id}"
    if kind == "ai":
        params["kind"] = "in.(ai,answer)"
    elif kind == "mine":
        params["kind"] = "in.(mine,quick)"
    if q:
        term = _escape_like(q.strip())[:100]
        params["or"] = f"(title.ilike.*{term}*,body.ilike.*{term}*)"
    rows = await db.select("notes", params)
    for r in rows:  # the list shows a snippet, not the whole body
        body = " ".join((r.pop("body", "") or "").split())
        r["snippet"] = body[:200]
    return rows


async def get_note(db: Any, note_id: str) -> dict[str, Any] | None:
    return await db.select_one("notes", {"select": NOTE_FULL, "id": f"eq.{note_id}"})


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
