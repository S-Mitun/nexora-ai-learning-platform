"""practice_questions / practice_sets / practice_answers (RLS: the student's own rows only)."""

from __future__ import annotations

from typing import Any

QUESTION = ("id,context_id,subject_id,unit_id,topic_id,type,level,bloom,stem,data,answer,explanation,sources,grounding,"
            "checked,language,difficulty,discrimination,fingerprint,created_at")
SET = ("id,context_id,subject_id,unit_id,topic_id,scope,title,level,question_ids,time_limit_s,status,started_at,"
       "submitted_at,score,max_score,created_at,updated_at")
ANSWER = "id,set_id,question_id,response,score,correct,graded_by,feedback,seconds,answered_at,graded_at"


def _in(ids: list[str]) -> str:
    return f"in.({','.join(sorted(set(ids)))})"


async def questions_by_id(db: Any, ids: list[str]) -> dict[str, dict[str, Any]]:
    if not ids:
        return {}
    rows = await db.select("practice_questions", {"select": QUESTION, "id": _in(ids)})
    return {r["id"]: r for r in rows}


async def bank(db: Any, context_id: str, *, subject_id: str | None = None, topic_ids: list[str] | None = None,
               level: str | None = None, kind: str | None = None, grounding: str | None = None,
               limit: int = 500) -> list[dict[str, Any]]:
    params = {"select": QUESTION, "context_id": f"eq.{context_id}", "order": "created_at.desc", "limit": str(limit)}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if topic_ids is not None:
        if not topic_ids:
            return []
        params["topic_id"] = _in(topic_ids)
    if level:
        params["level"] = f"eq.{level}"
    if kind:
        params["type"] = f"eq.{kind}"
    if grounding:
        params["grounding"] = f"eq.{grounding}"
    return await db.select("practice_questions", params)


async def stems(db: Any, context_id: str, subject_id: str | None, limit: int = 150) -> list[str]:
    """The newest question texts of the subject (for the duplicate check)."""
    params = {"select": "stem", "context_id": f"eq.{context_id}", "order": "created_at.desc", "limit": str(limit)}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    return [r["stem"] for r in await db.select("practice_questions", params)]


async def insert_questions(db: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Insert; a question the student already has (same fingerprint) is reused instead of repeated."""
    if not rows:
        return []
    found = await db.select("practice_questions", {"select": QUESTION, "context_id": f"eq.{rows[0]['context_id']}",
                                                   "fingerprint": _in([r["fingerprint"] for r in rows])})
    have = {r["fingerprint"]: r for r in found}
    new: dict[str, dict[str, Any]] = {}
    for r in rows:
        if r["fingerprint"] not in have:
            new.setdefault(r["fingerprint"], r)
    if new:
        for made in await db.insert("practice_questions", list(new.values())):
            have[made["fingerprint"]] = made
    return [have[r["fingerprint"]] for r in rows if r["fingerprint"] in have]


async def delete_question(db: Any, question_id: str) -> None:
    await db.delete("practice_questions", {"id": f"eq.{question_id}"})


async def create_set(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    return (await db.insert("practice_sets", {"status": "ready", "started_at": None, **values}))[0]


async def get_set(db: Any, set_id: str) -> dict[str, Any] | None:
    return await db.select_one("practice_sets", {"select": SET, "id": f"eq.{set_id}"})


async def update_set(db: Any, set_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    rows = await db.update("practice_sets", values, {"id": f"eq.{set_id}", "select": SET})
    return rows[0] if rows else None


async def delete_set(db: Any, set_id: str) -> None:
    await db.delete("practice_sets", {"id": f"eq.{set_id}"})


async def list_sets(db: Any, context_id: str, *, subject_id: str | None = None, status: str | None = None,
                    limit: int = 50) -> list[dict[str, Any]]:
    params = {"select": SET, "context_id": f"eq.{context_id}", "order": "created_at.desc", "limit": str(limit)}
    if subject_id:
        params["subject_id"] = f"eq.{subject_id}"
    if status:
        params["status"] = f"eq.{status}"
    return await db.select("practice_sets", params)


async def sets_created_since(db: Any, context_id: str, since: str) -> int:
    rows = await db.select("practice_sets", {"select": "id", "context_id": f"eq.{context_id}",
                                             "created_at": f"gte.{since}", "scope": "in.(topic,unit,subject)"})
    return len(rows)


async def answers_for_set(db: Any, set_id: str) -> dict[str, dict[str, Any]]:
    rows = await db.select("practice_answers", {"select": ANSWER, "set_id": f"eq.{set_id}"})
    return {r["question_id"]: r for r in rows}


async def save_answer(db: Any, values: dict[str, Any]) -> dict[str, Any]:
    values = {"graded_by": "pending", **values}
    rows = await db.insert("practice_answers", values, upsert=True, on_conflict="set_id,question_id")
    return rows[0]


async def update_answer(db: Any, answer_id: str, values: dict[str, Any]) -> None:
    await db.update("practice_answers", values, {"id": f"eq.{answer_id}"})


async def graded_answers(db: Any, question_ids: list[str] | None = None, limit: int = 2000) -> list[dict[str, Any]]:
    """Graded answers, newest first (all of the student's, or those of some questions)."""
    params = {"select": ANSWER, "graded_by": "neq.pending", "order": "graded_at.desc", "limit": str(limit)}
    if question_ids is not None:
        if not question_ids:
            return []
        params["question_id"] = _in(question_ids)
    return await db.select("practice_answers", params)
