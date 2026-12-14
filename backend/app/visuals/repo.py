"""saved_visuals / visual_comparisons / topic_diagrams (RLS: the student's own rows only)."""

from __future__ import annotations

from typing import Any

SAVED = "id,visual_id,level,example,formula,subject_id,topic_id,created_at"
COMPARISON = "id,context_id,subject_id,topic_id,kind,a,b,level,language,rows,sources,level_match,created_at"
DIAGRAM = ("id,context_id,subject_id,topic_id,kind,title,level,article_level,language,code,parts,links,created_at,"
           "updated_at")


async def rows(db: Any, table: str, columns: str, context_id: str, *, subject_id: str | None = None,
               topic_id: str | None = None, order: str = "created_at.desc") -> list[dict[str, Any]]:
    params = {"select": columns, "context_id": f"eq.{context_id}", "order": order, "limit": "100"}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if topic_id:
        params["topic_id"] = f"eq.{topic_id}"
    return await db.select(table, params)


async def remove(db: Any, table: str, row_id: str) -> bool:
    if not await db.select_one(table, {"select": "id", "id": f"eq.{row_id}"}):
        return False
    await db.delete(table, {"id": f"eq.{row_id}"})
    return True


async def save_visual(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    """The same picture saved twice stays one row."""
    return (await db.insert("saved_visuals", row, upsert=True,
                            on_conflict="user_id,context_id,visual_id,level,example,formula"))[0]


async def add_comparison(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("visual_comparisons", row))[0]


async def save_diagram(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    """One diagram per topic, kind, level and language: drawing it again replaces it."""
    return (await db.insert("topic_diagrams", row, upsert=True,
                            on_conflict="user_id,topic_id,kind,level,language"))[0]


async def made_since(db: Any, table: str, context_id: str, since: str) -> int:
    """Rows written by the AI since a moment (a diagram drawn again counts once)."""
    found = await db.select(table, {"select": "id", "context_id": f"eq.{context_id}", "updated_at": f"gte.{since}",
                                    "limit": "1000"})
    return len(found)


async def articles(db: Any, topic_id: str) -> list[dict[str, Any]]:
    return await db.select("topic_articles", {"select": "id,level,status,content", "topic_id": f"eq.{topic_id}",
                                              "language": "eq.en-IN"})
