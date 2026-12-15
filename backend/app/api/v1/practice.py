"""Practice hub (15R): topic / unit / subject tests generated from the student's materials, a question bank, timed
attempts, grading with explanations and citations, and mistake analysis.

Answer keys never leave the server before a set is submitted. Practice results *suggest* topic-status changes; they
never overwrite the student's own mark.
"""

from __future__ import annotations

import asyncio
import logging
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.api.limits import ai_route
from app.core.errors import AppError
from app.practice import generate, grade, irt, repo, sections
from app.practice import questions as qs
from app.providers.base import ProviderError
from app.providers.registry import get_embeddings, get_groq_services, get_practice_llm, get_sarvam
from app.repositories import academics as academics_repo
from app.repositories import events
from app.services import ai_budget

router = APIRouter(prefix="/practice")
logger = logging.getLogger("nexora.practice")

GRACE_SECONDS = 15  # answers saved this long after the time limit still count (network delay)
Level = Literal["easy", "moderate", "difficult", "advanced"]
QType = Literal["single", "multi", "true_false", "fill_blank", "matching", "ordering", "numerical", "short", "long"]


class CreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section: Literal[1, 2]  # 1: from your syllabus (syllabus, official books, open references) · 2: from your notes
    subject_id: UUID | None = None
    unit_id: UUID | None = None
    topic_id: UUID | None = None
    level: Level | Literal["auto"] = "auto"
    count: int = Field(default=8, ge=3, le=15)
    types: list[QType] = Field(default_factory=list, max_length=9)
    time_limit_min: int | None = Field(default=None, ge=1, le=180)
    language: Literal["en", "ta", "te"] = "en"
    reuse: bool = True  # use questions from the bank you have not answered yet before writing new ones
    material_id: UUID | None = None  # section 2 only: a quiz from this one file of the subject


class MistakesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section: Literal[1, 2] | None = None  # only the mistakes on questions of this section
    subject_id: UUID | None = None
    count: int = Field(default=10, ge=1, le=20)
    time_limit_min: int | None = Field(default=None, ge=1, le=180)


class BankSetIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_ids: list[UUID] = Field(min_length=1, max_length=40)
    title: str | None = Field(default=None, max_length=200)
    time_limit_min: int | None = Field(default=None, ge=1, le=180)


class AnswerIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    response: Any = None
    seconds: int | None = Field(default=None, ge=0, le=36000)
    sure: int | None = Field(default=None, ge=1, le=3)  # 1 guessed, 2 fairly sure, 3 sure
    page_shown: bool = False  # "Show the page" was used: the answer counts as given with help, for good


class ReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: Literal["wrong_key", "unclear", "not_in_syllabus", "other"]
    set_id: UUID | None = None  # the test it was seen in: its score is worked out again without the question


class SubmitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answers: dict[UUID, Any] = Field(default_factory=dict)


# ----------------------------------------------------------------- helpers
async def _context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Choose your class or course first.", status.HTTP_409_CONFLICT)
    return ctx


def _now() -> datetime:
    return datetime.now(UTC)


def _parse(ts: str | None) -> datetime | None:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")) if ts else None


def deadline(practice_set: dict[str, Any]) -> datetime | None:
    started = _parse(practice_set.get("started_at"))
    if not started or not practice_set.get("time_limit_s"):
        return None
    return started + timedelta(seconds=int(practice_set["time_limit_s"]))


def _late(practice_set: dict[str, Any]) -> bool:
    end = deadline(practice_set)
    return end is not None and _now() > end + timedelta(seconds=GRACE_SECONDS)


async def _scope(db: UserDB, context_id: str, body: CreateIn) -> dict[str, Any]:
    """Resolve topic / unit / subject (all must be in the current course) → what to ask about and which topics count."""
    topic = unit = None
    subject_id = str(body.subject_id) if body.subject_id else None
    version_id = None
    if body.topic_id:
        topic = await db.select_one("syllabus_topics", {"select": "id,title,unit_id,version_id",
                                                        "id": f"eq.{body.topic_id}"})
        if not topic:
            raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
        version_id = topic["version_id"]
    elif body.unit_id:
        unit = await db.select_one("syllabus_units", {"select": "id,title,number,version_id",
                                                      "id": f"eq.{body.unit_id}"})
        if not unit:
            raise AppError("NOT_FOUND", "Unit not found.", status.HTTP_404_NOT_FOUND)
        version_id = unit["version_id"]
    if version_id:
        version = await db.select_one("syllabus_versions", {"select": "id,subject_id", "id": f"eq.{version_id}"})
        owner = (version or {}).get("subject_id")
        if subject_id and owner and str(owner) != subject_id:
            raise AppError("WRONG_SUBJECT", "That topic belongs to another subject.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
        subject_id = str(owner) if owner else subject_id
    if not subject_id:
        raise AppError("CHOOSE_TOPIC", "Choose a subject, unit or topic first.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    subject = await db.select_one("subjects", {"select": "id,name", "id": f"eq.{subject_id}",
                                               "context_id": f"eq.{context_id}"})
    if not subject:
        raise AppError("WRONG_CONTEXT", "That subject is not in your current course.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    if topic:
        return {"scope": "topic", "subject": subject, "unit_id": topic["unit_id"], "topic_id": topic["id"],
                "about": f"{topic['title']} — {subject['name']}", "title": topic["title"], "topics": {topic["id"]}}
    if unit:
        rows = await db.select("syllabus_topics", {"select": "id,title", "unit_id": f"eq.{unit['id']}"})
        names = "; ".join(r["title"] for r in rows[:12])
        return {"scope": "unit", "subject": subject, "unit_id": unit["id"], "topic_id": None,
                "about": f"{unit['title']} ({names}) — {subject['name']}" if names else f"{unit['title']} — "
                f"{subject['name']}", "title": f"Unit {unit['number']}: {unit['title']}",
                "topics": {r["id"] for r in rows}}
    version = await db.select_one("syllabus_versions", {"select": "id", "subject_id": f"eq.{subject['id']}",
                                                        "is_active": "is.true"})
    rows = await db.select("syllabus_topics", {"select": "id", "version_id": f"eq.{version['id']}"}) \
        if version else []
    return {"scope": "subject", "subject": subject, "unit_id": None, "topic_id": None, "about": subject["name"],
            "title": subject["name"], "topics": {r["id"] for r in rows} if rows else None}


def latest_answers(answers: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Each question's most recent graded answer (rows come newest first)."""
    out: dict[str, dict[str, Any]] = {}
    for a in answers:
        out.setdefault(a["question_id"], a)
    return out


def _summary(practice_set: dict[str, Any], answered: int = 0, section: int | None = None) -> dict[str, Any]:
    end = deadline(practice_set)
    return {**{k: practice_set.get(k) for k in ("id", "title", "scope", "level", "status", "subject_id", "unit_id",
                                                  "topic_id", "time_limit_s", "started_at", "submitted_at", "score",
                                                  "max_score", "created_at")},
            "section": section or practice_set.get("section"),
            "count": len(practice_set["question_ids"]), "answered": answered,
            "deadline": end.isoformat() if end else None}


async def _ability(db: UserDB, context_id: str, subject_id: str) -> dict[str, Any]:
    questions = {q["id"]: q for q in await repo.bank(db, context_id, subject_id=subject_id, limit=1000)}
    rows = [{"score": a["score"], "difficulty": questions[a["question_id"]]["difficulty"],
             "discrimination": questions[a["question_id"]]["discrimination"]}
            for a in await repo.graded_answers(db) if a["question_id"] in questions]
    return irt.summary(rows)


async def _log(db: UserDB, context_id: str, event: str, practice_set: dict[str, Any], payload: dict[str, Any]) -> None:
    try:
        await events.log_event(db, context_id=context_id, event_type=event, subject_id=practice_set.get("subject_id"),
                               entity_type="practice_set", entity_id=practice_set["id"],
                               payload={"title": practice_set["title"][:120], **payload})
    except Exception as exc:  # noqa: BLE001 — the practice is saved; activity is a convenience
        logger.info("practice activity not recorded: %s", exc)


async def _set_or_404(db: UserDB, set_id: UUID) -> dict[str, Any]:
    row = await repo.get_set(db, str(set_id))
    if row is None:
        raise AppError("NOT_FOUND", "Practice test not found.", status.HTTP_404_NOT_FOUND)
    return row


async def _full(db: UserDB, practice_set: dict[str, Any], extra: dict[str, Any] | None = None) -> dict[str, Any]:
    """The set with its questions (answer keys and explanations only once submitted) and the saved answers."""
    by_id = await repo.questions_by_id(db, practice_set["question_ids"])
    answers, how, reported = await asyncio.gather(
        repo.answers_for_set(db, practice_set["id"]), repo.how_answered(db, practice_set["id"]),
        repo.reported(db, practice_set["question_ids"]))
    reveal = practice_set["status"] == "submitted"
    shown = [{**qs.public(by_id[i], reveal=reveal), "reported": i in reported}
             for i in practice_set["question_ids"] if i in by_id]
    keys = ("response", "score", "correct", "graded_by", "feedback", "seconds") if reveal else ("response", "seconds")
    saved = {qid: {**{k: a.get(k) for k in keys}, **how.get(qid, {"help": "none", "sure": None})}
             for qid, a in answers.items()}
    return {"set": _summary(practice_set, len(answers), sections.of_set(practice_set, by_id)),
            "questions": shown, "answers": saved, **(extra or {})}


# ----------------------------------------------------------------- overview
@router.get("/overview", summary="Unfinished and recent tests, your level per subject, bank and mistakes")
async def overview(_: CurrentUser, db: UserDB, section: int | None = Query(default=None, ge=1, le=2)) -> dict[str, Any]:
    """`section`: only the work of that section (1: from your syllabus, 2: from your notes); none: everything."""
    ctx = await _context(db)
    sets, questions, answers, subjects = await asyncio.gather(
        repo.list_sets(db, ctx["id"], limit=60, section=section),
        repo.bank(db, ctx["id"], section=section, limit=1000), repo.graded_answers(db),
        db.select("subjects", {"select": "id,name", "context_id": f"eq.{ctx['id']}", "archived_at": "is.null"}))
    if any("section" not in s for s in sets):  # before the column exists: marked by what their questions were made from
        everything = {q["id"]: q for q in await repo.bank(db, ctx["id"], limit=1000)} if section else \
            {q["id"]: q for q in questions}
        sets = [{**s, "section": sections.of_set(s, everything)} for s in sets]
        if section:
            sets = [s for s in sets if s["section"] == section]
    by_q = {q["id"]: q for q in questions}
    mine = [a for a in answers if a["question_id"] in by_q]
    latest = latest_answers(mine)
    open_sets = [s for s in sets if s["status"] == "ready"]
    saved = await db.select("practice_answers", {"select": "set_id",
                                                 "set_id": f"in.({','.join(s['id'] for s in open_sets)})"}) \
        if open_sets else []
    saved_count = Counter(r["set_id"] for r in saved)
    per_subject: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for a in mine:
        q = by_q[a["question_id"]]
        if q.get("subject_id"):
            per_subject[q["subject_id"]].append({"score": a["score"], "correct": a["correct"],
                                                 "difficulty": q["difficulty"],
                                                 "discrimination": q["discrimination"]})
    subject_rows = []
    for s in subjects:
        rows = per_subject.get(s["id"], [])
        subject_rows.append({"subject_id": s["id"], "name": s["name"], "answered": len(rows),
                             "correct": sum(1 for r in rows if r["correct"]),
                             "accuracy": round(sum(r["score"] for r in rows) / len(rows), 3) if rows else None,
                             **irt.summary(rows)})
    return {
        "unfinished": [_summary(s, saved_count.get(s["id"], 0)) for s in open_sets[:10]],
        "recent": [_summary(s, len(s["question_ids"])) for s in sets if s["status"] == "submitted"][:8],
        "subjects": subject_rows,
        "bank": {"total": len(questions), "unanswered": sum(1 for q in questions if q["id"] not in latest)},
        "mistakes": sum(1 for a in latest.values() if not a["correct"]),
    }


# ----------------------------------------------------------------- creating tests
@router.post("/sets", status_code=status.HTTP_201_CREATED, dependencies=[ai_route("practice", budget=False)],
             summary="A topic / unit / subject test: unanswered bank questions first, new ones written from your "
                     "materials")
async def create_set(body: CreateIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    if body.material_id and body.section != 2:
        raise AppError("FILE_NEEDS_SECTION_2", "A quiz from one of your files is made in Doubts from your notes.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    place = await _scope(db, ctx["id"], body)
    if body.material_id:
        place = {**place, "file": await _file(db, ctx["id"], body.material_id, place["subject"]["id"])}
    return await build_set(db, ctx, place, body)


async def _file(db: UserDB, context_id: str, material_id: UUID, subject_id: str) -> dict[str, Any]:
    """The one file a Section 2 quiz is made from: in the current course (Row Level Security keeps it the student's
    own), not in the Trash, and of the test's subject."""
    row = await db.select_one("materials", {"select": "id,title,subject_id", "id": f"eq.{material_id}",
                                            "context_id": f"eq.{context_id}", "deleted_at": "is.null"})
    if not row:
        raise AppError("NOT_FOUND", "That file is not in your library.", status.HTTP_404_NOT_FOUND)
    if str(row.get("subject_id") or "") != str(subject_id):
        raise AppError("WRONG_SUBJECT", "That file belongs to another subject.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    return row


def _cites(question: dict[str, Any], material_id: str) -> bool:
    return any(str(s.get("material_id")) == material_id for s in question.get("sources") or [])


async def build_set(db: UserDB, ctx: dict[str, Any], place: dict[str, Any], body: CreateIn) -> dict[str, Any]:
    """`place`: from `_scope`, with `file` when the quiz is made from one file only. The Progress hub narrows its
    "about" to one wrong idea (21R)."""
    subject_id = place["subject"]["id"]
    file = place.get("file")
    material_id = str(file["id"]) if file else None
    level = body.level
    if level == "auto":
        level = (await _ability(db, ctx["id"], subject_id))["suggested_level"]
    wanted = list(dict.fromkeys(body.types))
    reused: list[dict[str, Any]] = []
    if body.reuse:  # questions of this place and level the student has not answered yet
        topic_ids = [place["topic_id"]] if place["topic_id"] else (sorted(place["topics"]) if place["scope"] == "unit"
                                                                    else None)
        pool = [q for q in await repo.bank(db, ctx["id"], subject_id=subject_id, topic_ids=topic_ids, level=level)
                if sections.of_question(q) == body.section  # a test from your notes never reuses syllabus questions
                and (material_id is None or _cites(q, material_id))]  # a quiz from one file: that file's questions
        answered = {a["question_id"] for a in await repo.graded_answers(db)}
        fresh = [q for q in pool if q["id"] not in answered and (not wanted or q["type"] in wanted)
                 and q["language"] == body.language]
        outline = await generate.about_course_document(db, fresh)
        reused = [q for q in fresh if q["id"] not in outline][: body.count]
    made: dict[str, Any] = {"questions": [], "grounding": "material", "level_match": "exact", "rejected": {}}
    need = body.count - len(reused)
    if need > 0:
        made_today, _used = await asyncio.gather(  # a test of questions already in the bank needs no AI budget
            repo.sets_created_since(db, ctx["id"], ai_budget.today_start_utc()), ai_budget.check(db))
        if made_today >= ai_budget.DAILY["practice"]:
            raise ai_budget.limit_reached("practice")
        llm = get_practice_llm()
        if llm is None:
            raise AppError("AI_NOT_CONFIGURED", "Practice questions are not set up on the server yet.",
                           status.HTTP_503_SERVICE_UNAVAILABLE)
        try:
            made = await generate.make_questions(
                db, about=place["about"], level=level, count=need, types=wanted or None,
                topic_id=place["topic_id"], subject_id=subject_id, allowed_topics=place["topics"],
                existing=[q["stem"] for q in reused] + await repo.stems(db, ctx["id"], subject_id),
                language=body.language, llm=llm, groq=get_groq_services(), sarvam=get_sarvam(),
                embedder=get_embeddings(), section=body.section, material_id=material_id)
        except generate.NotEnoughMaterial as exc:
            if not reused:
                raise AppError("NOT_ENOUGH_MATERIAL", "Nothing covers this yet. Upload a book or slides for it.",
                               status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
        except ProviderError as exc:
            if not reused:
                raise AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                               status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    rows = [{**q, "context_id": ctx["id"], "subject_id": subject_id, "unit_id": place["unit_id"]}
            for q in made["questions"]]
    new = await repo.insert_questions(db, rows)
    chosen = list({q["id"]: q for q in reused + new}.values())
    if not chosen:
        raise AppError("NO_QUESTIONS", "No question passed the checks. Try again or pick other types.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT,
                       details={"rejected": made["rejected"]})
    title = f"{file.get('title') or 'Your file'} · {place['title']}" if file else place["title"]
    practice_set = await repo.create_set(db, {
        "context_id": ctx["id"], "subject_id": subject_id, "unit_id": place["unit_id"], "topic_id": place["topic_id"],
        "scope": place["scope"], "title": title[:200], "level": level, "section": body.section,
        "question_ids": [q["id"] for q in chosen],
        "time_limit_s": body.time_limit_min * 60 if body.time_limit_min else None})
    return await _full(db, practice_set, {
        "made": {"new": len(new), "reused": len(reused), "asked": body.count, "rejected": made["rejected"],
                 "grounding": made["grounding"], "level_match": made["level_match"]}})


@router.post("/sets/mistakes", status_code=status.HTTP_201_CREATED,
             summary="Try again the questions you got wrong last time")
async def mistakes_set(body: MistakesIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    questions = {q["id"]: q for q in await repo.bank(db, ctx["id"], subject_id=str(body.subject_id)
                                                      if body.subject_id else None, limit=1000)}
    latest = latest_answers([a for a in await repo.graded_answers(db) if a["question_id"] in questions])
    wrong = [questions[qid] for qid, a in latest.items() if not a["correct"]
             and (body.section is None or sections.of_question(questions[qid]) == body.section)][: body.count]
    if not wrong:
        raise AppError("NO_MISTAKES", "No mistakes to practise.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    level = Counter(q["level"] for q in wrong).most_common(1)[0][0]
    subjects = {q.get("subject_id") for q in wrong}
    practice_set = await repo.create_set(db, {
        "context_id": ctx["id"], "subject_id": subjects.pop() if len(subjects) == 1 else None, "scope": "mistakes",
        "section": body.section or sections.backfill("practice_sets", [q.get("grounding") for q in wrong]),
        "title": "Your mistakes, once more", "level": level, "question_ids": [q["id"] for q in wrong],
        "time_limit_s": body.time_limit_min * 60 if body.time_limit_min else None})
    return await _full(db, practice_set)


@router.post("/sets/bank", status_code=status.HTTP_201_CREATED, summary="A test from questions you picked")
async def bank_set(body: BankSetIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    ids = [str(i) for i in dict.fromkeys(body.question_ids)]
    found = await repo.questions_by_id(db, ids)
    if len(found) != len(ids) or any(q["context_id"] != ctx["id"] for q in found.values()):
        raise AppError("NOT_FOUND", "Some questions were not found in this course.", status.HTTP_404_NOT_FOUND)
    level = Counter(q["level"] for q in found.values()).most_common(1)[0][0]
    subjects = {q.get("subject_id") for q in found.values()}
    practice_set = await repo.create_set(db, {
        "context_id": ctx["id"], "subject_id": subjects.pop() if len(subjects) == 1 else None, "scope": "bank",
        "section": sections.backfill("practice_sets", [q.get("grounding") for q in found.values()]),
        "title": " ".join((body.title or "Questions you picked").split())[:200], "level": level, "question_ids": ids,
        "time_limit_s": body.time_limit_min * 60 if body.time_limit_min else None})
    return await _full(db, practice_set)


# ----------------------------------------------------------------- taking a test
@router.get("/sets", summary="Your practice tests (newest first)")
async def list_sets(_: CurrentUser, db: UserDB, subject_id: UUID | None = None,
                    status_: Literal["ready", "submitted"] | None = Query(default=None, alias="status"),
                    ) -> dict[str, Any]:
    ctx = await _context(db)
    rows = await repo.list_sets(db, ctx["id"], subject_id=str(subject_id) if subject_id else None, status=status_)
    return {"sets": [_summary(s) for s in rows]}


@router.get("/sets/{set_id}", summary="A test: questions, your saved answers (results once submitted)")
async def get_set(set_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    practice_set = await _set_or_404(db, set_id)
    extra = await _results(db, practice_set) if practice_set["status"] == "submitted" else {}
    return await _full(db, practice_set, extra)


@router.post("/sets/{set_id}/start", summary="Start the clock (only matters when the test has a time limit)")
async def start_set(set_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    practice_set = await _set_or_404(db, set_id)
    if practice_set["status"] == "ready" and not practice_set.get("started_at"):
        practice_set = await repo.update_set(db, practice_set["id"], {"started_at": _now().isoformat()}) \
            or practice_set
    return {"set": _summary(practice_set)}


@router.put("/sets/{set_id}/answers/{question_id}", summary="Save your answer to one question (graded on submit)")
async def save_answer(set_id: UUID, question_id: UUID, body: AnswerIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    practice_set = await _set_or_404(db, set_id)
    if str(question_id) not in practice_set["question_ids"]:
        raise AppError("NOT_FOUND", "That question is not in this test.", status.HTTP_404_NOT_FOUND)
    if practice_set["status"] == "submitted":
        raise AppError("SUBMITTED", "This test is already submitted.", status.HTTP_409_CONFLICT)
    if _late(practice_set):
        raise AppError("TIME_UP", "Time is up. Submit to see your results.",
                       status.HTTP_409_CONFLICT)
    extra: dict[str, Any] = {}  # only what was said: an earlier "sure" or "page shown" is never taken back
    if body.sure is not None:
        extra["sure"] = body.sure
    if body.page_shown:
        extra["help"] = "page"
    row = await repo.save_answer(db, {"set_id": practice_set["id"], "question_id": str(question_id),
                                      "response": body.response, "seconds": body.seconds, "graded_by": "pending",
                                      "score": None, "correct": None, "feedback": {}, **extra})
    if not practice_set.get("started_at"):
        await repo.update_set(db, practice_set["id"], {"started_at": _now().isoformat()})
    return {"saved": True, "answered_at": row.get("answered_at")}


async def _grade_all(db: UserDB, practice_set: dict[str, Any], only_pending: bool = False) -> None:
    by_id = await repo.questions_by_id(db, practice_set["question_ids"])
    answers = await repo.answers_for_set(db, practice_set["id"])
    llm = get_practice_llm()
    if any(q["type"] not in qs.AUTO_GRADED for q in by_id.values()) and await ai_budget.is_used_up(db):
        llm = None  # today's AI budget is used up: written answers wait, everything else is marked now
    limit = asyncio.Semaphore(2)  # written answers: two at a time (free per-minute allowance)

    async def one(qid: str) -> None:
        q, a = by_id.get(qid), answers.get(qid)
        if q is None:
            return
        if a is None:  # not answered: counts as 0 (recorded, so mistake analysis sees it)
            a = await repo.save_answer(db, {"set_id": practice_set["id"], "question_id": qid, "response": None})
        elif only_pending and a["graded_by"] != "pending":
            return
        if q["type"] in qs.AUTO_GRADED:
            score, feedback = grade.auto(q, a.get("response"))
            by = "auto"
        else:
            async with limit:
                result = await grade.written(llm, q, a.get("response"))
            if result is None:
                return  # stays pending; "Grade again" retries
            score, feedback = result
            by = "ai"
        await repo.update_answer(db, a["id"], {"score": score, "correct": grade.is_correct(q["type"], score),
                                               "graded_by": by, "feedback": feedback,
                                               "graded_at": _now().isoformat()})

    await asyncio.gather(*(one(qid) for qid in practice_set["question_ids"]))


async def _score(db: UserDB, practice_set: dict[str, Any]) -> dict[str, float]:
    """The marks of a test without the questions the student reported."""
    answers, reported = await asyncio.gather(repo.answers_for_set(db, practice_set["id"]),
                                             repo.reported(db, practice_set["question_ids"]))
    return {"score": round(sum(float(a["score"] or 0) for i, a in answers.items() if i not in reported), 2),
            "max_score": float(len([i for i in practice_set["question_ids"] if i not in reported]))}


async def _results(db: UserDB, practice_set: dict[str, Any]) -> dict[str, Any]:
    """Score, per-topic accuracy and status suggestions (never applied automatically)."""
    by_id = await repo.questions_by_id(db, practice_set["question_ids"])
    answers, reported = await asyncio.gather(repo.answers_for_set(db, practice_set["id"]),
                                             repo.reported(db, practice_set["question_ids"]))
    by_id = {i: q for i, q in by_id.items() if i not in reported}
    pending = sum(1 for i, a in answers.items() if a["graded_by"] == "pending" and i not in reported)
    per_topic: dict[str, list[float]] = defaultdict(list)
    for qid, q in by_id.items():
        a = answers.get(qid)
        if q.get("topic_id") and a and a.get("score") is not None:
            per_topic[q["topic_id"]].append(float(a["score"]))
    topics = []
    if per_topic:
        ids = ",".join(per_topic)
        titles = {t["id"]: t["title"] for t in await db.select("syllabus_topics", {"select": "id,title",
                                                                                   "id": f"in.({ids})"})}
        marks = {p["topic_id"]: p["status"] for p in await db.select("topic_progress", {"select": "topic_id,status",
                                                                                         "topic_id": f"in.({ids})"})}
        for tid, scores in per_topic.items():
            accuracy = sum(scores) / len(scores)
            current = marks.get(tid, "not_started")
            suggestion = None
            if len(scores) >= 3 and accuracy >= 0.8 and current != "completed":
                suggestion = "completed"
            elif len(scores) >= 3 and accuracy < 0.5 and current == "completed":
                suggestion = "in_progress"
            topics.append({"topic_id": tid, "title": titles.get(tid, ""), "asked": len(scores),
                           "accuracy": round(accuracy, 3), "status": current, "suggestion": suggestion})
    return {"topics": topics, "pending": pending}


@router.post("/sets/{set_id}/submit", summary="Submit: grade every answer, show explanations and sources")
async def submit_set(set_id: UUID, body: SubmitIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    practice_set = await _set_or_404(db, set_id)
    if practice_set["status"] == "submitted":
        return await _full(db, practice_set, await _results(db, practice_set))
    if body.answers and not _late(practice_set):  # last answers sent with the submit (late ones do not count)
        for qid, response in body.answers.items():
            if str(qid) in practice_set["question_ids"]:
                await repo.save_answer(db, {"set_id": practice_set["id"], "question_id": str(qid),
                                            "response": response, "graded_by": "pending"})
    await _grade_all(db, practice_set)
    marks = await _score(db, practice_set)
    practice_set = await repo.update_set(db, practice_set["id"], {
        "status": "submitted", "submitted_at": _now().isoformat(), **marks,
        "started_at": practice_set.get("started_at") or _now().isoformat()}) or practice_set
    await _log(db, practice_set["context_id"], "practice.completed", practice_set,
               {**marks, "scope": practice_set["scope"]})
    return await _full(db, practice_set, await _results(db, practice_set))


@router.post("/sets/{set_id}/regrade", dependencies=[ai_route("practice")],
             summary="Grade again the written answers the AI could not grade yet")
async def regrade_set(set_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    practice_set = await _set_or_404(db, set_id)
    if practice_set["status"] != "submitted":
        raise AppError("NOT_SUBMITTED", "Submit the test first.", status.HTTP_409_CONFLICT)
    await _grade_all(db, practice_set, only_pending=True)
    practice_set = await repo.update_set(db, practice_set["id"], await _score(db, practice_set)) or practice_set
    return await _full(db, practice_set, await _results(db, practice_set))


@router.delete("/sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Delete a test (its questions stay in your bank)")
async def delete_set(set_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    practice_set = await _set_or_404(db, set_id)
    await repo.delete_set(db, practice_set["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------- question bank and mistakes
@router.get("/questions", summary="Question bank (answers shown for questions you have answered)")
async def question_bank(
    _: CurrentUser, db: UserDB, subject_id: UUID | None = None, topic_id: UUID | None = None,
    level: Level | None = None, type: QType | None = None,  # noqa: A002 — the API's field name
    grounding: Literal["material", "general", "official"] | None = None,
    state: Literal["all", "unanswered", "wrong", "right"] = "all",
) -> dict[str, Any]:
    ctx = await _context(db)
    rows = await repo.bank(db, ctx["id"], subject_id=str(subject_id) if subject_id else None,
                           topic_ids=[str(topic_id)] if topic_id else None, level=level, kind=type,
                           grounding=grounding)
    ids = {q["id"] for q in rows}
    graded = [a for a in await repo.graded_answers(db) if a["question_id"] in ids]
    latest = latest_answers(graded)
    tries = Counter(a["question_id"] for a in graded)
    out = []
    for q in rows:
        last = latest.get(q["id"])
        st = "unanswered" if last is None else ("right" if last["correct"] else "wrong")
        if state != "all" and st != state:
            continue
        out.append({**qs.public(q, reveal=last is not None), "state": st, "tries": tries.get(q["id"], 0)})
    return {"questions": out}


@router.delete("/questions/{question_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Remove a question from your bank")
async def delete_question(question_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    found = await repo.questions_by_id(db, [str(question_id)])
    if not found:
        raise AppError("NOT_FOUND", "Question not found.", status.HTTP_404_NOT_FOUND)
    await repo.delete_question(db, str(question_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/questions/{question_id}/report", summary="Something is wrong with this question: it is never used again "
                                                        "and leaves every score")
async def report_question(question_id: UUID, body: ReportIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    if not await repo.questions_by_id(db, [str(question_id)]):
        raise AppError("NOT_FOUND", "Question not found.", status.HTTP_404_NOT_FOUND)
    await db.update("practice_questions", {"reported_at": _now().isoformat(), "report_reason": body.reason},
                    {"id": f"eq.{question_id}"})
    practice_set = await repo.get_set(db, str(body.set_id)) if body.set_id else None
    if practice_set and practice_set["status"] == "submitted" and str(question_id) in practice_set["question_ids"]:
        practice_set = await repo.update_set(db, practice_set["id"], await _score(db, practice_set)) or practice_set
        return {"reported": True, "set": _summary(practice_set)}
    return {"reported": True}


@router.get("/mistakes", summary="Mistake analysis: wrong and often-missed questions, weak topics, types and levels")
async def mistakes(_: CurrentUser, db: UserDB, subject_id: UUID | None = None,
                   section: int | None = Query(default=None, ge=1, le=2)) -> dict[str, Any]:
    """`section`: only the questions of that section (1: from your syllabus, 2: from your notes)."""
    ctx = await _context(db)
    questions = {q["id"]: q for q in await repo.bank(db, ctx["id"], subject_id=str(subject_id)
                                                      if subject_id else None, limit=1000)
                 if section is None or sections.of_question(q) == section}
    graded = [a for a in await repo.graded_answers(db) if a["question_id"] in questions]
    latest = latest_answers(graded)
    wrong_count = Counter(a["question_id"] for a in graded if not a["correct"])

    def group(key: str) -> list[dict[str, Any]]:
        asked: Counter[str] = Counter()
        missed: Counter[str] = Counter()
        for qid, a in latest.items():
            value = questions[qid].get(key)
            if value:
                asked[value] += 1
                missed[value] += 0 if a["correct"] else 1
        return sorted(({"key": k, "asked": n, "wrong": missed[k], "accuracy": round(1 - missed[k] / n, 3)}
                       for k, n in asked.items()), key=lambda r: (r["accuracy"], -r["asked"]))

    by_topic = group("topic_id")
    if by_topic:
        titles = {t["id"]: t["title"] for t in await db.select("syllabus_topics", {
            "select": "id,title", "id": f"in.({','.join(r['key'] for r in by_topic)})"})}
        for r in by_topic:
            r["title"] = titles.get(r["key"], "")
    wrong = [{**qs.public(questions[qid], reveal=True), "your_answer": a.get("response"), "feedback": a.get("feedback"),
              "times_wrong": wrong_count[qid]} for qid, a in latest.items() if not a["correct"]]
    often = [{**qs.public(questions[qid], reveal=True), "times_wrong": n} for qid, n in wrong_count.most_common()
             if n >= 2][:10]
    return {"answered": len(latest), "wrong": wrong[:50], "often_missed": often, "by_topic": by_topic[:15],
            "by_type": group("type"), "by_level": group("level")}
