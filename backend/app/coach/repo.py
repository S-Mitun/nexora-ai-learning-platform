"""coach_guides / coach_tasks / coach_attempts (RLS: the student's own rows only)."""

from __future__ import annotations

from typing import Any

from app.core.errors import AppError
from app.db.newer import missing
from app.practice import sections

TASK = ("id,context_id,subject_id,unit_id,topic_id,board,marks,level,language,title,question,question_by,words_from,"
        "words_to,key_points,model_answer,sources,grounding,level_match,created_at,updated_at")
TASK_ROW = "id,subject_id,topic_id,board,marks,level,language,title,question,created_at"
ATTEMPT = "id,task_id,answer,words,status,waiting_reason,score,max_score,points,advice,feedback,created_at,marked_at"


async def guides(db: Any) -> dict[tuple[str, int], dict[str, Any]]:
    rows = await db.select("coach_guides", {"select": "board,marks,words_from,words_to", "limit": "200"})
    return {(r["board"], int(r["marks"])): r for r in rows}


async def save_guide(db: Any, row: dict[str, Any]) -> None:
    await db.insert("coach_guides", row, upsert=True, on_conflict="user_id,board,marks")


async def reset_guide(db: Any, board: str, marks: int) -> None:
    await db.delete("coach_guides", {"board": f"eq.{board}", "marks": f"eq.{marks}"})


async def add_task(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    try:
        return (await db.insert("coach_tasks", row))[0]
    except AppError as exc:
        if not missing(exc) or "section" not in row:
            raise
        # the section column is not there yet: the task must not be lost because of it
        return (await db.insert("coach_tasks", {k: v for k, v in row.items() if k != "section"}))[0]


async def get_task(db: Any, task_id: str) -> dict[str, Any] | None:
    return await db.select_one("coach_tasks", {"select": TASK, "id": f"eq.{task_id}"})


async def tasks(db: Any, context_id: str, subject_id: str | None = None, limit: int = 50,
                section: int | None = None) -> list[dict[str, Any]]:
    """Newest first. With a section, the database picks that section's rows before the limit counts them."""
    params = {"select": TASK_ROW, "context_id": f"eq.{context_id}", "order": "created_at.desc", "limit": str(limit)}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if section:
        return await sections.filtered(lambda p: _tasks(db, p), params, section, "coach_tasks")
    return await _tasks(db, params)


async def _tasks(db: Any, params: dict[str, str]) -> list[dict[str, Any]]:
    try:
        return await db.select("coach_tasks", {**params, "select": f"{TASK_ROW},grounding,section"})
    except AppError as exc:
        if not missing(exc):
            raise
        return await db.select("coach_tasks", {**params, "select": f"{TASK_ROW},grounding"})  # no section column yet


async def delete_task(db: Any, task_id: str) -> None:
    await db.delete("coach_tasks", {"id": f"eq.{task_id}"})


async def tasks_since(db: Any, since: str) -> int:
    return len(await db.select("coach_tasks", {"select": "id", "created_at": f"gte.{since}", "limit": "500"}))


async def attempts(db: Any, task_id: str) -> list[dict[str, Any]]:
    """The attempts of one question, newest first."""
    return await db.select("coach_attempts", {"select": ATTEMPT, "task_id": f"eq.{task_id}",
                                              "order": "created_at.desc", "limit": "50"})


async def attempt_scores(db: Any, task_ids: list[str]) -> list[dict[str, Any]]:
    if not task_ids:
        return []
    return await db.select("coach_attempts", {
        "select": "id,task_id,status,score,max_score,created_at", "task_id": f"in.({','.join(task_ids)})",
        "order": "created_at.desc", "limit": "1000"})


async def get_attempt(db: Any, attempt_id: str) -> dict[str, Any] | None:
    return await db.select_one("coach_attempts", {"select": ATTEMPT, "id": f"eq.{attempt_id}"})


async def add_attempt(db: Any, row: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("coach_attempts", row))[0]


async def update_attempt(db: Any, attempt_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("coach_attempts", values, {"id": f"eq.{attempt_id}", "select": ATTEMPT})
    return rows[0] if rows else None


async def marked_since(db: Any, since: str) -> int:
    return len(await db.select("coach_attempts", {"select": "id", "marked_at": f"gte.{since}", "limit": "500"}))
