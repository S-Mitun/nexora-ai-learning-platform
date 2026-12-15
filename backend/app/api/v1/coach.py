"""Answer-writing coach (26R), inside the Practice hub: write exam answers by marks.

The student picks a board pattern, the marks, a topic (or types a question) and a level. The key points come from
their own pages. They write; the coach gives marks per key point with their own words as evidence, says what is
missing, and gives advice for an answer of that size. Key points and the model answer leave the server only after an
attempt. An answer is saved before it is marked, so a busy AI never loses it.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.api.deps import CurrentUser, UserDB
from app.api.v1.practice import _context, _scope
from app.assistant import repo as chat_repo
from app.assistant import service as assistant
from app.coach import guides, marking, repo, write
from app.core.errors import AppError
from app.practice import sections
from app.providers.base import ProviderError
from app.providers.registry import get_groq_services, get_practice_llm, get_sarvam
from app.repositories import events

router = APIRouter(prefix="/coach")
logger = logging.getLogger("nexora.coach")

TASKS_PER_DAY = 30  # the free AI allowance is shared by everyone
MARKS_PER_DAY = 60
Board = Literal["anna_university", "cbse", "other"]
Level = Literal["easy", "moderate", "difficult", "advanced"]


class GuideIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    board: Board
    marks: int = Field(ge=guides.MIN_MARKS, le=guides.MAX_MARKS)
    words_from: int = Field(ge=1, le=2000)
    words_to: int = Field(ge=1, le=2000)

    @model_validator(mode="after")
    def _order(self) -> GuideIn:
        if self.words_from > self.words_to:
            raise ValueError("the smaller number of words comes first")
        return self


class TaskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section: Literal[1, 2]  # 1: from your syllabus (syllabus, official books, open references) · 2: from your notes
    board: Board
    marks: int = Field(ge=guides.MIN_MARKS, le=guides.MAX_MARKS)
    level: Level = "moderate"
    subject_id: UUID | None = None
    unit_id: UUID | None = None
    topic_id: UUID | None = None
    question: str | None = Field(default=None, max_length=1000)
    language: Literal["en", "ta", "te"] = "en"

    @field_validator("question")
    @classmethod
    def _tidy(cls, v: str | None) -> str | None:
        v = " ".join((v or "").split())
        if v and len(v) < 8:
            raise ValueError("the question is too short")
        return v or None


class AttemptIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answer: str = Field(min_length=1, max_length=30_000)


# ----------------------------------------------------------------- helpers
async def _task_or_404(db: UserDB, task_id: UUID | str) -> dict[str, Any]:
    row = await repo.get_task(db, str(task_id))
    if row is None:
        raise AppError("NOT_FOUND", "Question not found.", status.HTTP_404_NOT_FOUND)
    return row


def _guide_of(task: dict[str, Any]) -> dict[str, Any]:
    """The length guide kept with the question, so a later change does not rewrite old work."""
    marks = int(task["marks"])
    return {"board": task["board"], "marks": marks, "words_from": task["words_from"], "words_to": task["words_to"],
            "cap": guides.cap(task["words_to"]), "plan": list(guides.PLANS[guides.band(marks)]),
            "needed": guides.needed_words(marks)}


def public(task: dict[str, Any], attempts: list[dict[str, Any]]) -> dict[str, Any]:
    """What the browser gets: key points, sources and the model answer only after an attempt."""
    out = {k: task.get(k) for k in ("id", "subject_id", "unit_id", "topic_id", "board", "marks", "level", "language",
                                    "title", "question", "question_by", "grounding", "level_match", "created_at")}
    out |= {"points": len(task["key_points"]), "guide": _guide_of(task), "key_points": None, "model_answer": None,
            "model_words": None, "sources": []}
    if attempts:
        out |= {"key_points": [{k: p.get(k) for k in ("point", "marks", "evidence", "source", "grounding")}
                               for p in task["key_points"]],
                "model_answer": task["model_answer"], "model_words": guides.count_words(task["model_answer"]),
                "sources": task["sources"]}
    return {"task": out, "attempts": attempts}


async def _log(db: UserDB, task: dict[str, Any], event: str, payload: dict[str, Any]) -> None:
    try:
        await events.log_event(db, context_id=task["context_id"], event_type=event, subject_id=task.get("subject_id"),
                               entity_type="coach_task", entity_id=task["id"],
                               payload={"title": task["title"][:120], **payload})
    except Exception as exc:  # noqa: BLE001 - the answer is saved; activity is a convenience
        logger.info("coach activity not recorded: %s", exc)


async def _mark(db: UserDB, task: dict[str, Any], attempt: dict[str, Any]) -> dict[str, Any]:
    """Mark a saved attempt now, or leave it waiting with the plain reason."""
    async def wait(reason: str) -> dict[str, Any]:
        return await repo.update_attempt(db, attempt["id"], {"waiting_reason": reason}) \
            or {**attempt, "waiting_reason": reason}

    llm = get_practice_llm()
    if llm is None:
        return await wait("not_set_up")
    if await repo.marked_since(db, chat_repo.today_start_utc()) >= MARKS_PER_DAY:
        return await wait("limit")
    result = await marking.mark(llm, task, attempt["answer"])
    if result is None:
        return await wait("busy")
    result = await marking.in_language(result, get_sarvam(), task["language"])
    saved = await repo.update_attempt(db, attempt["id"], {
        "status": "marked", "waiting_reason": None, "score": result["score"], "points": result["points"],
        "feedback": result["feedback"], "marked_at": datetime.now(UTC).isoformat()})
    await _log(db, task, "practice.answer_coached", {"score": result["score"], "max_score": task["marks"]})
    return saved or {**attempt, **result, "status": "marked"}


# ----------------------------------------------------------------- length guides
@router.get("/guides", summary="Mark values per board and the length guide for each (yours or Nexora's)")
async def get_guides(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    mine = await repo.guides(db)
    curriculum = ctx.get("curricula") or {}
    boards = []
    for board in guides.BOARDS:
        marks = sorted({*guides.PATTERNS[board], *(m for b, m in mine if b == board)})
        boards.append({"board": board, "guides": [guides.guide(board, m, mine) for m in marks]})
    return {"suggested": guides.suggest_board(ctx),
            "course_board": curriculum.get("name") or ctx.get("custom_curriculum"), "boards": boards,
            "official": False}  # no official document of any board is held: the app says these are a guide


@router.get("/guides/{board}/{marks}", summary="The length guide for one mark value")
async def one_guide(board: Board, marks: int, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    if not guides.MIN_MARKS <= marks <= guides.MAX_MARKS:
        raise AppError("BAD_MARKS", f"Choose between {guides.MIN_MARKS} and {guides.MAX_MARKS} marks.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    return {"guide": guides.guide(board, marks, await repo.guides(db))}


@router.put("/guides", summary="Change the length guide for one mark value")
async def put_guide(body: GuideIn, user: CurrentUser, db: UserDB) -> dict[str, Any]:
    await repo.save_guide(db, {**body.model_dump(), "user_id": str(user.id)})
    return {"guide": guides.guide(body.board, body.marks, await repo.guides(db))}


@router.delete("/guides/{board}/{marks}", summary="Go back to Nexora's length guide")
async def delete_guide(board: Board, marks: int, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    await repo.reset_guide(db, board, marks)
    return {"guide": guides.guide(board, marks)}


# ----------------------------------------------------------------- questions
@router.get("/tasks", summary="Your written answers: each question with its latest and best marks")
async def list_tasks(_: CurrentUser, db: UserDB, subject_id: UUID | None = None,
                     limit: int = Query(default=30, ge=1, le=100),
                     section: int | None = Query(default=None, ge=1, le=2)) -> dict[str, Any]:
    """`section`: only the questions of that section (1: from your syllabus, 2: from your notes)."""
    ctx = await _context(db)
    rows = await repo.tasks(db, ctx["id"], str(subject_id) if subject_id else None, limit)
    for r in rows:
        r["section"] = r.get("section") or sections.backfill("coach_tasks", [r.get("grounding")])
    if section:
        rows = [r for r in rows if r["section"] == section]
    tries: dict[str, list[dict[str, Any]]] = {}
    for a in await repo.attempt_scores(db, [r["id"] for r in rows]):
        tries.setdefault(a["task_id"], []).append(a)
    out = []
    for r in rows:
        mine = tries.get(r["id"], [])
        scores = [a["score"] for a in mine if a["score"] is not None]
        row = {k: r.get(k) for k in (*repo.TASK_ROW.split(","), "section")}
        out.append({**row, "attempts": len(mine), "latest": scores[0] if scores else None,
                    "best": max(scores) if scores else None,
                    "waiting": bool(mine) and mine[0]["status"] == "waiting"})
    return {"tasks": out}


async def _allowed(groq: Any, question: str) -> bool:
    """The study policy check; when both check models are away the question passes (as in the assistant)."""
    if groq is None:
        return True
    verdict = await assistant.check_question(groq, question)
    return not (verdict is not None and getattr(verdict, "violation", False))


@router.post("/tasks", status_code=status.HTTP_201_CREATED,
             summary="A question of this many marks, with key points from your own pages")
async def create_task(body: TaskIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _scope(db, ctx["id"], body)
    if await repo.tasks_since(db, chat_repo.today_start_utc()) >= TASKS_PER_DAY:
        raise AppError("DAILY_LIMIT", f"Daily limit reached ({TASKS_PER_DAY} questions). It resets at midnight.",
                       status.HTTP_429_TOO_MANY_REQUESTS)
    llm = get_practice_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "The answer coach is not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    guide = guides.guide(body.board, body.marks, await repo.guides(db))
    groq = get_groq_services()
    if body.question and not await _allowed(groq, body.question):
        raise AppError("QUESTION_BLOCKED", "This question cannot be used here. Ask about your subject.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    try:
        made = await write.make_task(
            db, about=place["about"], question=body.question, marks=body.marks, level=body.level,
            words=(guide["words_from"], guide["words_to"]), topic_id=place["topic_id"],
            subject_id=place["subject"]["id"], language=body.language, llm=llm, groq=groq, sarvam=get_sarvam(),
            section=body.section)
    except write.NotCovered as exc:
        raise AppError("NOT_ENOUGH_MATERIAL", f"Your pages do not say enough for {body.marks} marks on this. Add pages "
                       "about it, or choose fewer marks.", status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except ProviderError as exc:
        raise AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    if not body.question and not await _allowed(groq, made["question"]):
        raise AppError("NO_QUESTION", "No question passed the checks. Try again or choose another topic.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    task = await repo.add_task(db, {
        **made, "context_id": ctx["id"], "subject_id": place["subject"]["id"], "unit_id": place["unit_id"],
        "topic_id": place["topic_id"], "section": body.section, "board": body.board, "marks": body.marks,
        "level": body.level,
        "title": place["title"][:200], "question_by": "student" if body.question else "ai",
        "words_from": guide["words_from"], "words_to": guide["words_to"]})
    return public(task, [])


@router.get("/tasks/{task_id}", summary="One question with your attempts (key points and model answer after the first)")
async def get_task(task_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    task = await _task_or_404(db, task_id)
    return public(task, await repo.attempts(db, task["id"]))


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a question and its attempts")
async def delete_task(task_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    task = await _task_or_404(db, task_id)
    await repo.delete_task(db, task["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------- answers
@router.post("/tasks/{task_id}/attempts", status_code=status.HTTP_201_CREATED,
             summary="Hand in an answer: it is saved first, then marked")
async def add_attempt(task_id: UUID, body: AttemptIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    task = await _task_or_404(db, task_id)
    guide = _guide_of(task)
    answer = body.answer.replace("\x00", "").strip()
    words = guides.count_words(answer)
    if words < guide["needed"]:
        raise AppError("TOO_SHORT", f"Write at least {guide['needed']} words first.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT, details={"words": words, "needed": guide["needed"]})
    if words > guide["cap"]:
        raise AppError("TOO_LONG", f"Your answer has {words} words. The most for this question is {guide['cap']}.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT, details={"words": words, "cap": guide["cap"]})
    attempt = await repo.add_attempt(db, {
        "task_id": task["id"], "answer": answer, "words": words, "status": "waiting", "waiting_reason": "busy",
        "score": None, "max_score": task["marks"], "points": [], "feedback": "", "marked_at": None,
        "advice": guides.advice(answer, task["marks"], task["words_from"], task["words_to"])})
    marked = await _mark(db, task, attempt)
    earlier = [a for a in await repo.attempts(db, task["id"]) if a["id"] != marked["id"]]
    return public(task, [marked, *earlier])


@router.post("/attempts/{attempt_id}/mark", summary="Mark again an answer that is still waiting")
async def mark_again(attempt_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    attempt = await repo.get_attempt(db, str(attempt_id))
    if attempt is None:
        raise AppError("NOT_FOUND", "Answer not found.", status.HTTP_404_NOT_FOUND)
    task = await _task_or_404(db, attempt["task_id"])
    if attempt["status"] == "waiting":
        await _mark(db, task, attempt)
    return public(task, await repo.attempts(db, task["id"]))
