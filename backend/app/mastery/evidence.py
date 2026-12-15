"""What a student has shown they can do, in one place: graded practice answers and lab answers the server checked.

Every mastery word and the Gap Map read from here, so no two screens can count differently.

`read` gives (questions, answers). An answer has, next to the columns of `practice_answers`:

    help     "none": given alone · "page": the page was shown first · "full" or "partial": a worked solution was open
    sure     1 guessed, 2 fairly sure, 3 sure, None not asked
    source   "practice" or "lab"
    mistake  the mistake the lab named, if any

Lab answers get a question row of their own (kind "lab", the level's difficulty), and two answers to the same lab
task share one question. Answers the browser marked by itself are left out: only the server's check counts.
Questions the student reported as wrong are left out with their answers.
Questions made from the student's own files (grounding "material", Section 2) are left out with their answers: the
Gap Map, Progress and Pathways count Section 1 work only, so a quiz made from someone's notes cannot move the map.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from collections.abc import Iterable
from typing import Any

from app.core.errors import AppError
from app.db.newer import missing
from app.practice import irt

logger = logging.getLogger("nexora.mastery")
QUESTION = "id,topic_id,subject_id,type,level,difficulty,grounding,options:data->options"
ANSWER = "id,set_id,question_id,response,score,correct,answered_at,graded_at"
LAB = "id,lab_key,topic_id,subject_id,level,help,correct,settings,result,created_at"
# Not part of the task: what the student wrote, the question in words, and the step of the lab it was asked in. The same
# question asked again in another step must stay the same question, or it could count as "a different one solved".
ANSWER_KEYS = ("answer", "answers", "given", "response", "step")


def alone(answers: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Only answers given without help: marks with help can hide weak learning."""
    return [a for a in answers if (a.get("help") or "none") == "none"]


def task_id(row: dict[str, Any]) -> str:
    """The same lab task always gives the same id, whatever was answered."""
    task = {k: v for k, v in (row.get("settings") or {}).items() if k not in ANSWER_KEYS}
    text = json.dumps([row["lab_key"], task], sort_keys=True, ensure_ascii=False)
    return f"lab:{hashlib.sha256(text.encode()).hexdigest()[:24]}"


def from_labs(rows: Iterable[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    questions: dict[str, dict[str, Any]] = {}
    answers = []
    for r in rows:
        if not r.get("topic_id") or r.get("correct") is None:
            continue
        qid = task_id(r)
        questions[qid] = {"id": qid, "topic_id": r["topic_id"], "subject_id": r.get("subject_id"), "type": "lab",
                          "level": r["level"], "difficulty": irt.prior(r["level"])[0], "options": None}
        answers.append({"id": r["id"], "question_id": qid, "response": "lab", "score": float(bool(r["correct"])),
                        "correct": bool(r["correct"]), "graded_at": r["created_at"], "answered_at": r["created_at"],
                        "set_id": r["id"], "source": "lab", "sure": None,
                        "help": "none" if r.get("help") == "own" else r.get("help") or "full",
                        "mistake": (r.get("result") or {}).get("mistake")})
    return list(questions.values()), answers


async def _with_new_columns(db: Any, table: str, select: str, extra: str, where: dict[str, str],
                            ) -> list[dict[str, Any]]:
    """The loop's new columns are optional: until the migration is applied the rows are read without them."""
    try:
        return await db.select_all(table, {"select": f"{select},{extra}", **where}, cap=20_000)
    except AppError as exc:
        if not missing(exc):
            raise
        logger.info("%s read without %s: %s", table, extra, exc.code)
        return await db.select_all(table, {"select": select, **where}, cap=20_000)


async def _labs(db: Any, where: dict[str, str]) -> list[dict[str, Any]]:
    try:
        return await db.select_all("lab_experiments", {
            "select": LAB, "kind": "eq.question", "checked_by": "eq.server", "topic_id": "not.is.null", **where,
            "order": "created_at.asc,id"}, cap=20_000)
    except AppError as exc:  # the labs' table is not there yet
        logger.info("lab answers not read: %s", exc.code)
        return []


async def read(db: Any, context_id: str, subject_id: str | None = None,
               ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    where = {"context_id": f"eq.{context_id}"}
    if subject_id:
        where["subject_id"] = f"eq.{subject_id}"
    questions, answers, labs = await asyncio.gather(
        _with_new_columns(db, "practice_questions", QUESTION, "reported_at", where),
        _with_new_columns(db, "practice_answers", ANSWER, "help,sure",
                          {"graded_by": "neq.pending", "order": "graded_at.asc,id"}),
        _labs(db, where))
    questions = [q for q in questions if not q.get("reported_at") and q.get("grounding") != "material"]
    mine = {q["id"] for q in questions}
    lab_questions, lab_answers = from_labs(labs)
    practice = [{"help": "none", "sure": None, **a, "source": "practice"} for a in answers if a["question_id"] in mine]
    return questions + lab_questions, practice + lab_answers
