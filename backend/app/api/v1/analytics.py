"""Progress hub (21R): mastery, coverage, trends, knowledge gaps, mistake patterns and the exam-day memory forecast.

Everything is counted from the student's own rows, for the active course only. No AI writes any number. Each share is
sent with the count it is based on, and is null when there is too little to say anything.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field

from app.analytics import load, mistakes, progress
from app.api.deps import CurrentUser, UserDB
from app.api.limits import ai_route
from app.api.v1 import practice as practice_api
from app.api.v1.revision import _context, _schedule, zone
from app.core.errors import AppError
from app.mastery import bkt, evidence, model
from app.mastery import topic as mastery
from app.practice import sections
from app.revision import forecast as memory

router = APIRouter(prefix="/analytics")
CARD = "id,subject_id,topic_id,front,state,step,stability,difficulty,due,last_review,reps,suspended"
FURTHEST = 365  # days: the memory model says little about a later exam


async def _subject(db: UserDB, context_id: str, subject_id: UUID | None) -> str | None:
    if subject_id is None:
        return None
    if not await db.select_one("subjects", {"select": "id", "id": f"eq.{subject_id}",
                                            "context_id": f"eq.{context_id}"}):
        raise AppError("NOT_FOUND", "Subject not found in your current course.", status.HTTP_404_NOT_FOUND)
    return str(subject_id)


async def _titles(db: UserDB, topic_ids: Any) -> dict[str, str]:
    rows = await load.by_ids(db, "syllabus_topics", "id,title", "id", {t for t in topic_ids if t})
    return {t["id"]: t["title"] for t in rows}


# ----------------------------------------------------------------- progress
@router.get("/overview", summary="Progress of the course or one subject: coverage, mastery, practice, revision, labs, "
                                 "gaps, and this period against the one before")
async def overview(_: CurrentUser, db: UserDB, days: Literal["7", "28", "84", "168"] = "28",
                   subject_id: UUID | None = None, detail: bool = False) -> dict[str, Any]:
    """`detail`: also every unit and topic (used for one subject)."""
    ctx = await _context(db)
    subject = await _subject(db, ctx["id"], subject_id)
    now = datetime.now(UTC)
    settings, sched = await _schedule(db)
    tz = zone(settings["timezone"])
    period = progress.Period(now.astimezone(tz).date(), int(days), tz)
    course, (shown, given), cards, reviews, labs = await asyncio.gather(
        load.course(db, ctx["id"], subject), evidence.read(db, ctx["id"], subject), load.cards(db, ctx["id"], subject),
        load.reviews(db, period.since), load.labs(db, ctx["id"], period.since, subject))
    topics = [t for s in course for t in s["topics"]]
    links = await load.links(db, [t["id"] for t in topics])
    recalls = mastery.recalls_of(cards, now, sched)
    parents = {t["id"]: t["parent_id"] for t in topics if t.get("parent_id")}
    known = mastery.build(shown, evidence.alone(given), recalls, parents)
    questions = [q for q in shown if q["type"] != "lab"]  # the practice numbers are about practice only
    answers = [a for a in given if a["source"] == "practice"]
    subjects, gaps = [], []
    for s in course:
        units = progress.topic_rows(s, known, links, recalls, questions, cards)
        gaps += progress.gaps(units, s)
        subjects.append({"subject_id": s["id"], "name": s["name"], "has_syllabus": s["version_id"] is not None,
                         **progress.totals(units), **({"units": units} if detail else {})})
    order = ("wrong_mark", "weak", "fading", "untested")
    gaps.sort(key=lambda g: (order.index(g["kind"]), -g["answers"]))
    return {
        "period": {"days": period.days, "from": period.start.isoformat(), "to": period.today.isoformat(),
                   "before_from": period.before.isoformat(),
                   "before_to": (period.start - timedelta(days=1)).isoformat()},
        "minimum": {"answers": mastery.MIN_ANSWERS, "share": progress.MIN_SHARE, "compare": progress.MIN_COMPARE},
        "mastery_source": next((m.source for m in known.values()), bkt.params().source),
        "mastery_trained": bkt.params().trained or model.shipped() is not None,
        "subjects": subjects, "gaps": gaps[:12],
        "practice": progress.practice(questions, answers, period),
        "revision": progress.revision(cards, reviews, period),
        "labs": progress.labs(labs, period),
    }


# ----------------------------------------------------------------- mistakes
@router.get("/mistakes", summary="Mistake patterns, and wrong ideas that came back, next to the passage that corrects "
                                 "them")
async def mistake_patterns(_: CurrentUser, db: UserDB, subject_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    subject = await _subject(db, ctx["id"], subject_id)
    # questions made from the student's own files (Section 2) are no part of Progress
    where = {"select": mistakes.QUESTION, "context_id": f"eq.{ctx['id']}", "grounding": "neq.material"}
    if subject:
        where["subject_id"] = f"eq.{subject}"
    questions, answers = await asyncio.gather(
        db.select_all("practice_questions", where, cap=20_000),
        db.select_all("practice_answers", {"select": load.ANSWER, "graded_by": "neq.pending",
                                           "order": "graded_at.asc,id"}, cap=20_000))
    out = mistakes.patterns(questions, answers)
    titles = await _titles(db, [*(g["key"] for g in out["by_topic"]), *(i["topic_id"] for i in out["ideas"]),
                                *(o["topic_id"] for o in out["wrong_options"])])
    for g in out["by_topic"]:
        g["title"] = titles.get(g["key"], "")
    for row in (*out["ideas"], *out["wrong_options"]):
        row["topic"] = titles.get(row["topic_id"] or "", "")
    return {**out, "minimum": mistakes.MIN_ASKED}


class RepairIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: UUID  # a question answered wrongly: its passage is what the new questions are about
    count: int = Field(default=4, ge=3, le=5)
    language: Literal["en", "ta", "te"] = "en"


@router.post("/mistakes/practice", status_code=status.HTTP_201_CREATED,
             dependencies=[ai_route("practice", budget=False)],
             summary="3 to 5 new questions on one wrong idea, through the practice generator")
async def repair(body: RepairIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    question = await db.select_one("practice_questions", {
        "select": mistakes.QUESTION, "id": f"eq.{body.question_id}", "context_id": f"eq.{ctx['id']}"})
    if question is None:
        raise AppError("NOT_FOUND", "Question not found.", status.HTTP_404_NOT_FOUND)
    wrong = await db.select_one("practice_answers", {"select": "id", "question_id": f"eq.{body.question_id}",
                                                     "correct": "is.false"})
    if wrong is None:
        raise AppError("NOT_A_MISTAKE", "You have not answered this question wrongly.", status.HTTP_409_CONFLICT)
    ask = practice_api.CreateIn(section=sections.of_question(question), topic_id=question.get("topic_id"),
                                subject_id=question.get("subject_id"),
                                level=question["level"], count=body.count, language=body.language, reuse=False)
    place = await practice_api._scope(db, ctx["id"], ask)
    place = {**place, "about": f"{place['about']}: {mistakes.repair_focus(question)}"}
    return await practice_api.build_set(db, ctx, place, ask)


# ----------------------------------------------------------------- memory on the exam day
@router.get("/memory-forecast", summary="What you will still remember on the exam day, with and without your planned "
                                        "reviews, and how right such forecasts were so far")
async def memory_forecast(_: CurrentUser, db: UserDB, exam: date | None = None,
                          subject_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    subject = await _subject(db, ctx["id"], subject_id)
    now = datetime.now(UTC)
    where = {"select": CARD, "context_id": f"eq.{ctx['id']}"}
    if subject:
        where["subject_id"] = f"eq.{subject}"
    (settings, sched), cards, plans = await asyncio.gather(
        _schedule(db), sections.filtered(lambda p: db.select_all("revision_cards", p, cap=5_000), where, 1,
                          "revision_cards"),  # Progress counts Section 1 cards only
        load.optional(db, "exam_plans", {"select": "id,title,subject_id,exam_date", "context_id": f"eq.{ctx['id']}",
                                         "order": "exam_date,id"}))
    tz = zone(settings["timezone"])
    today = now.astimezone(tz).date()
    exams = [{"title": p["title"], "subject_id": p["subject_id"], "date": p["exam_date"]} for p in plans or []
             if date.fromisoformat(str(p["exam_date"])) >= today and (not subject or p["subject_id"] == subject)]
    if exam is None and exams:
        exam = date.fromisoformat(str(exams[0]["date"]))
    if exam is not None and not today <= exam <= today + timedelta(days=FURTHEST):
        raise AppError("BAD_DATE", "Choose an exam date from today up to one year ahead.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    reviews = await load.by_ids(db, "revision_reviews", "id,card_id,rating,retrievability,reviewed_at", "card_id",
                                [c["id"] for c in cards if c.get("last_review")])
    result = None
    if exam is not None:
        last_day = datetime.combine(exam, time(0), tz).astimezone(UTC)
        result = await asyncio.to_thread(memory.forecast, cards, now, last_day,
                                         max(now, last_day + timedelta(hours=9)), sched)
        titles = await _titles(db, [*(t["topic_id"] for t in result["topics"]),
                                    *(c["topic_id"] for c in result["weakest"])])
        for row in (*result["topics"], *result["weakest"]):
            row["title"] = titles.get(row["topic_id"] or "", "")
    return {"exam": exam.isoformat() if exam else None, "today": today.isoformat(), "exams": exams,
            "target": settings["retention"], "forecast": result, "back_test": memory.back_test(reviews),
            "reviewed_cards": sum(1 for c in cards if c.get("last_review")), "all_cards": len(cards)}
