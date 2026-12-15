"""Learning Pathways hub (22R): "What next, in what order?"

- Next steps: suggestions worked out from real signals only, each with its score in named parts and the reason with the
  real numbers; done or dismissed ones do not come back until something changes. No AI text anywhere.
- Syllabus order with what is done, what is open and what must be learned first; the four levels of one topic.
- The student's own pathways: make, reorder, tick, delete.
- Exam countdown planner: a day by day plan that respects what must be learned first, spaces revision, says when the
  time is not enough and what it left out, and is worked out again after missed days.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, date, datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.maps import graph as g
from app.maps import repo as maps_repo
from app.pathways import engine, planner, repo, signals
from app.pathways.mastery import LEVELS, TopicMastery, read_mastery
from app.practice import sections
from app.repositories import academics as academics_repo
from app.repositories import curriculum as curriculum_repo
from app.repositories import events

router = APIRouter(prefix="/pathways")
logger = logging.getLogger("nexora.pathways")
MAX_STEPS = 200
MAX_AHEAD = 400  # days before an exam a plan can start


class FeedbackIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=3, max_length=200)
    status: Literal["opened", "done", "dismissed"]


class StepIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=300)
    topic_id: UUID | None = None


class PathIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    subject_id: UUID | None = None
    steps: list[StepIn] = Field(default_factory=list, max_length=MAX_STEPS)


class PathUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    order: list[UUID] | None = Field(default=None, max_length=MAX_STEPS)  # every step id, in the new order


class TickIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    done: bool


class PlanIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject_id: UUID
    title: str = Field(default="", max_length=200)
    exam_date: date
    daily_minutes: int = Field(ge=15, le=720)
    topic_minutes: int = Field(default=60, ge=15, le=480)
    days_off: list[int] = Field(default_factory=list, max_length=6)
    off_dates: list[date] = Field(default_factory=list, max_length=120)
    unit_ids: list[UUID] = Field(default_factory=list, max_length=50)

    @field_validator("days_off")
    @classmethod
    def weekdays(cls, v: list[int]) -> list[int]:
        if any(d not in range(7) for d in v):
            raise ValueError("a day off is 0 (Monday) to 6 (Sunday)")
        return sorted(set(v))


class PlanUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    exam_date: date | None = None
    daily_minutes: int | None = Field(default=None, ge=15, le=720)
    topic_minutes: int | None = Field(default=None, ge=15, le=480)
    days_off: list[int] | None = Field(default=None, max_length=6)
    off_dates: list[date] | None = Field(default=None, max_length=120)

    @field_validator("days_off")
    @classmethod
    def weekdays(cls, v: list[int] | None) -> list[int] | None:
        return PlanIn.weekdays(v) if v is not None else None


# ----------------------------------------------------------------- helpers
def _now() -> datetime:
    return datetime.now(UTC)


async def _context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Choose your class or course first.", status.HTTP_409_CONFLICT)
    return ctx


def _not_found(what: str) -> AppError:
    return AppError("NOT_FOUND", f"{what} not found.", status.HTTP_404_NOT_FOUND)


async def _log(db: UserDB, context_id: str, event: str, subject_id: str | None, payload: dict[str, Any],
               entity_id: str | None = None) -> None:
    try:
        await events.log_event(db, context_id=context_id, event_type=event, subject_id=subject_id,
                               entity_type="pathway", entity_id=entity_id, payload=payload)
    except Exception as exc:  # noqa: BLE001 - the plan is saved; activity is a convenience
        logger.info("pathway activity not recorded: %s", exc)


def _mastery(m: TopicMastery | None) -> dict[str, Any] | None:
    return {"word": m.word, "score": m.share, "answers": m.answers, "basis": m.basis} if m else None


async def _subject_tree(db: UserDB, context_id: str, subject_id: str) -> dict[str, Any]:
    tree = await maps_repo.course_tree(db, context_id, subject_id)
    if not tree:
        raise AppError("WRONG_CONTEXT", "That subject is not in your current course.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    return tree[0]


# ----------------------------------------------------------------- next steps
@router.get("/next", summary="What to do next, best first, each with its reason and score parts")
async def next_steps(_: CurrentUser, db: UserDB, subject_id: UUID | None = None, focus: UUID | None = None,
                     limit: int = Query(default=8, ge=1, le=20)) -> dict[str, Any]:
    ctx = await _context(db)
    s = await signals.read(db, ctx["id"], focus=str(focus) if focus else None, now=_now())
    if subject_id:
        _only(s, str(subject_id))
    return {"suggestions": engine.recommend(s, limit), "basis": engine.basis(s)}


def _only(s: engine.Signals, subject_id: str) -> None:
    """Keep the signals of one subject (the subject workspace)."""
    s.topics = {i: t for i, t in s.topics.items() if t.subject_id == subject_id}
    s.mastery = {i: m for i, m in s.mastery.items() if i in s.topics}
    s.cards = {i: c for i, c in s.cards.items() if i == subject_id}
    s.files = [f for f in s.files if f.subject_id == subject_id]
    s.plans = [p for p in s.plans if p.subject_id == subject_id]


@router.post("/next/feedback", summary="Opened, done or not now: a done or dismissed suggestion is not repeated")
async def feedback(body: FeedbackIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    s = await signals.read(db, ctx["id"], now=_now())
    found = next((c for c in engine.candidates(s) if c["key"] == body.key), None)
    if found is None:  # the signal is already gone, so it cannot come back anyway
        return {"saved": False}
    if body.status == "opened" and body.key in s.hidden:
        return {"saved": False}
    await repo.record(db, {"context_id": ctx["id"], "subject_id": found["subject_id"], "topic_id": found["topic_id"],
                           "key": body.key, "kind": found["kind"], "status": body.status, "score": found["score"],
                           "parts": found["parts"]})
    return {"saved": True}


# ----------------------------------------------------------------- syllabus order
@router.get("/order", summary="The syllabus in order: done, open, what to learn first, and how practice went")
async def order(_: CurrentUser, db: UserDB, subject_id: UUID) -> dict[str, Any]:
    ctx = await _context(db)
    tree, stored, mastery = await asyncio.gather(
        _subject_tree(db, ctx["id"], str(subject_id)), maps_repo.prerequisites(db, ctx["id"], str(subject_id)),
        read_mastery(db, ctx["id"]))
    needs = signals.needed_by([tree], stored)
    ordered = g.sequence(tree["units"], tree["topics"])
    by_id = {t["id"]: t for t in ordered}
    units: dict[str, dict[str, Any]] = {}
    for u in sorted(tree["units"], key=lambda u: u.get("position") or 0):
        units[u["id"]] = {"id": u["id"], "number": u.get("number"), "title": u["title"], "topics": []}
    for t in ordered:
        first = [by_id[n] for n in needs.get(t["id"], []) if n in by_id]
        units[t["unit_id"]]["topics"].append({
            "id": t["id"], "title": t["title"], "status": t["status"], "subtopics": len(t["subtopics"]),
            "mastery": _mastery(mastery.get(t["id"])),
            "needs": [{"id": n["id"], "title": n["title"], "done": n["status"] == "completed"} for n in first]})
    done = sum(1 for t in ordered if t["status"] == "completed")
    return {"subject": {"id": tree["id"], "name": tree["name"], "has_syllabus": tree["version_id"] is not None},
            "units": list(units.values()), "topics": len(ordered), "done": done}


@router.get("/route/{topic_id}", summary="One topic from Easy to Advanced: which levels are reached, and what to use")
async def route(topic_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    topic = await db.select_one("syllabus_topics", {"select": "id,title,syllabus_versions(subject_id)",
                                                    "id": f"eq.{topic_id}"})
    if not topic:
        raise _not_found("Topic")
    tid = topic["id"]
    mastery, articles, questions, cards = await asyncio.gather(
        read_mastery(db, ctx["id"]),
        db.select("topic_articles", {"select": "id,level,language", "topic_id": f"eq.{tid}", "status": "eq.ready"}),
        db.select("practice_questions", {"select": "id,level", "context_id": f"eq.{ctx['id']}",
                                         "topic_id": f"eq.{tid}", "limit": "1000"}),
        sections.filtered(lambda p: db.select("revision_cards", p),  # Section 1 cards only
                          {"select": "id,level", "context_id": f"eq.{ctx['id']}", "topic_id": f"eq.{tid}",
                           "limit": "1000"}, 1, "revision_cards"))
    m = mastery.get(tid)
    current = m.next_level if m else LEVELS[0]
    levels = []
    for lv in LEVELS:
        result = m.by_level.get(lv) if m else None
        levels.append({
            "level": lv, "state": "reached" if result and result.reached else "now" if lv == current else "later",
            "answers": result.answers if result else 0, "score": result.score if result else None,
            "article": any(a["level"] == lv for a in articles),
            "questions": sum(1 for q in questions if q["level"] == lv),
            "cards": sum(1 for c in cards if c["level"] == lv)})
    return {"topic": {"id": tid, "title": topic["title"],
                      "subject_id": (topic.get("syllabus_versions") or {}).get("subject_id")},
            "levels": levels, "rule": {"answers": engine.LEVEL_ANSWERS, "score": 0.7}}


# ----------------------------------------------------------------- own pathways
async def _path_or_404(db: UserDB, path_id: UUID) -> dict[str, Any]:
    row = await repo.get_path(db, str(path_id))
    if row is None:
        raise _not_found("Pathway")
    return row


async def _steps(db: UserDB, context_id: str, steps: list[StepIn]) -> list[dict[str, Any]]:
    """Title and topic of new steps; a topic must be in this course and gives its title when none is written."""
    wanted = {str(s.topic_id) for s in steps if s.topic_id}
    titles: dict[str, str] = {}
    if wanted:
        for subject in await maps_repo.course_tree(db, context_id):
            titles.update({t["id"]: t["title"] for t in subject["topics"] if t["id"] in wanted})
        if wanted - set(titles):
            raise _not_found("Topic")
    out = []
    for s in steps:
        title = " ".join((s.title or titles.get(str(s.topic_id), "")).split())[:300]
        if not title:
            raise AppError("EMPTY_STEP", "Write the step or choose a topic.", status.HTTP_422_UNPROCESSABLE_CONTENT)
        out.append({"title": title, "topic_id": str(s.topic_id) if s.topic_id else None})
    return out


@router.get("/mine", summary="Your own pathways with their steps")
async def my_paths(_: CurrentUser, db: UserDB, subject_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    return {"paths": await repo.paths(db, ctx["id"], str(subject_id) if subject_id else None)}


@router.post("/mine", status_code=status.HTTP_201_CREATED, summary="Make your own pathway")
async def create_path(body: PathIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    if body.subject_id:
        await _subject_tree(db, ctx["id"], str(body.subject_id))
    steps = await _steps(db, ctx["id"], body.steps)
    title = " ".join(body.title.split())
    if not title:
        raise AppError("EMPTY_TITLE", "Give the pathway a name.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    row = await repo.create_path(db, {"context_id": ctx["id"], "title": title,
                                      "subject_id": str(body.subject_id) if body.subject_id else None})
    await repo.add_steps(db, [{**s, "path_id": row["id"], "position": i} for i, s in enumerate(steps)])
    await _log(db, ctx["id"], "pathway.created", row["subject_id"], {"title": title[:120]}, row["id"])
    return {"path": await repo.get_path(db, row["id"])}


@router.patch("/mine/{path_id}", summary="Rename a pathway or put its steps in a new order")
async def update_path(path_id: UUID, body: PathUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _path_or_404(db, path_id)
    if body.title and body.title.strip():
        await repo.rename_path(db, row["id"], " ".join(body.title.split()))
    if body.order is not None:
        by_id = {s["id"]: s for s in row["steps"]}
        order_ids = [str(i) for i in body.order]
        if sorted(order_ids) != sorted(by_id):
            raise AppError("STEPS_CHANGED", "The steps changed meanwhile. Nothing was moved.",
                           status.HTTP_409_CONFLICT)
        await repo.place_steps(db, [{**{k: by_id[i].get(k) for k in ("id", "path_id", "topic_id", "title", "done_at")},
                                     "position": n} for n, i in enumerate(order_ids)])
    return {"path": await repo.get_path(db, row["id"])}


@router.post("/mine/{path_id}/steps", status_code=status.HTTP_201_CREATED, summary="Add a step at the end")
async def add_step(path_id: UUID, body: StepIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _path_or_404(db, path_id)
    if len(row["steps"]) >= MAX_STEPS:
        raise AppError("TOO_MANY", f"A pathway holds up to {MAX_STEPS} steps.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    step = (await _steps(db, row["context_id"], [body]))[0]
    after = max((s["position"] for s in row["steps"]), default=-1) + 1
    await repo.add_steps(db, [{**step, "path_id": row["id"], "position": min(1000, after)}])
    return {"path": await repo.get_path(db, row["id"])}


@router.patch("/mine/{path_id}/steps/{step_id}", summary="Tick a step, or untick it")
async def tick_step(path_id: UUID, step_id: UUID, body: TickIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _path_or_404(db, path_id)
    step = await repo.update_step(db, row["id"], str(step_id), {"done_at": _now().isoformat() if body.done else None})
    if step is None:
        raise _not_found("Step")
    return {"step": step}


@router.delete("/mine/{path_id}/steps/{step_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Remove a step")
async def remove_step(path_id: UUID, step_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    row = await _path_or_404(db, path_id)
    await repo.delete_step(db, row["id"], str(step_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/mine/{path_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a pathway and its steps")
async def delete_path(path_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    row = await _path_or_404(db, path_id)
    await repo.delete_path(db, row["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------- exam countdown planner
async def _plan_or_404(db: UserDB, plan_id: UUID) -> dict[str, Any]:
    row = await repo.get_plan(db, str(plan_id))
    if row is None:
        raise _not_found("Plan")
    return row


def _check_date(exam: date, today: date) -> None:
    if exam <= today:
        raise AppError("EXAM_DATE", "The exam must be after today.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    if (exam - today).days > MAX_AHEAD:
        raise AppError("EXAM_DATE", "That exam is more than a year away. Plan it later.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)


async def _calculate(db: UserDB, plan: dict[str, Any], tree: dict[str, Any], today: date, tz: Any) -> None:
    """Work the plan out from today and put it in place (ticked tasks stay)."""
    stored, mastery, old = await asyncio.gather(
        maps_repo.prerequisites(db, plan["context_id"], plan["subject_id"]), read_mastery(db, plan["context_id"]),
        repo.tasks(db, [plan["id"]]))
    needs = signals.needed_by([tree], stored)
    units = set(plan.get("unit_ids") or []) & {u["id"] for u in tree["units"]}  # gone after a new syllabus: plan all
    topics = [planner.PlanTopic(
        id=t["id"], title=t["title"], status=t["status"], needs=tuple(needs.get(t["id"], [])),
        weak=(m := mastery.get(t["id"])) is not None and m.word == "weak",
        wanted=not units or t["unit_id"] in units) for t in g.sequence(tree["units"], tree["topics"])]
    done, used_today, _ = planner.already_done(
        [{**t, "done_on": signals.local_day(t["done_at"], tz) if t.get("done_at") else None} for t in old], today)
    made = planner.make_plan(planner.Request(
        topics=topics, today=today, exam=date.fromisoformat(str(plan["exam_date"])),
        daily_minutes=plan["daily_minutes"], topic_minutes=plan["topic_minutes"],
        days_off=frozenset(plan["days_off"] or []),
        off_dates=frozenset(date.fromisoformat(str(d)) for d in plan["off_dates"] or []), done=done,
        used_today=used_today))
    rows = [{k: t[k] for k in ("topic_id", "day", "position", "kind", "minutes", "part", "parts", "reason")}
            for t in made["tasks"]]
    await repo.replace_tasks(db, plan["id"], today.isoformat(), made["summary"], rows)


async def _full(db: UserDB, plan_id: str, today: date) -> dict[str, Any]:
    plan = await repo.get_plan(db, plan_id)
    assert plan is not None  # read or written a moment ago under the same RLS
    tasks = await repo.tasks(db, [plan_id])
    ids = {t["topic_id"] for t in tasks if t.get("topic_id")}
    titles = {t["id"]: t["title"] for t in await maps_repo.by_ids(db, "syllabus_topics", "id,title", ids)}
    missed = [t for t in tasks if not t.get("done_at") and date.fromisoformat(str(t["day"])) < today]
    return {"plan": {**plan, "days_left": (date.fromisoformat(str(plan["exam_date"])) - today).days},
            "tasks": [{**t, "title": titles.get(t.get("topic_id") or "")} for t in tasks],
            "today": today.isoformat(), "missed": len(missed), "missed_days": len({str(t["day"]) for t in missed})}


async def _today(db: UserDB) -> tuple[date, Any]:
    tz = await signals.zone(db)
    return _now().astimezone(tz).date(), tz


@router.get("/exams", summary="Your exam plans, the nearest exam first")
async def list_plans(_: CurrentUser, db: UserDB, subject_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    (today, _tz), rows = await asyncio.gather(_today(db), repo.plans(db, ctx["id"],
                                                                     str(subject_id) if subject_id else None))
    tasks = await repo.tasks(db, [r["id"] for r in rows])
    out = []
    for r in rows:
        mine = [t for t in tasks if t["plan_id"] == r["id"]]
        out.append({**{k: r[k] for k in ("id", "subject_id", "title", "exam_date")},
                    "days_left": (date.fromisoformat(str(r["exam_date"])) - today).days, "tasks": len(mine),
                    "done": sum(1 for t in mine if t.get("done_at")),
                    "today": sum(1 for t in mine if not t.get("done_at") and str(t["day"]) == today.isoformat()),
                    "missed": sum(1 for t in mine if not t.get("done_at") and str(t["day"]) < today.isoformat())})
    return {"plans": out}


@router.post("/exams", status_code=status.HTTP_201_CREATED, summary="Plan an exam: date, minutes a day, days off")
async def create_plan(body: PlanIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    today, tz = await _today(db)
    _check_date(body.exam_date, today)
    tree = await _subject_tree(db, ctx["id"], str(body.subject_id))
    if not any(not t.get("parent_id") for t in tree["topics"]):
        raise AppError("NO_SYLLABUS", "Add a syllabus with topics first.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    units = {u["id"] for u in tree["units"]}
    chosen = [str(u) for u in body.unit_ids]
    if set(chosen) - units:
        raise _not_found("Unit")
    plan = await repo.create_plan(db, {
        "context_id": ctx["id"], "subject_id": tree["id"], "title": " ".join(body.title.split()) or tree["name"][:200],
        "exam_date": body.exam_date.isoformat(), "daily_minutes": body.daily_minutes,
        "topic_minutes": body.topic_minutes, "days_off": body.days_off,
        "off_dates": sorted({d.isoformat() for d in body.off_dates}), "unit_ids": chosen,
        "planned_on": today.isoformat(), "summary": {}})
    await _calculate(db, plan, tree, today, tz)
    await _log(db, ctx["id"], "pathway.exam_planned", tree["id"], {"title": plan["title"][:120]}, plan["id"])
    return await _full(db, plan["id"], today)


@router.get("/exams/{plan_id}", summary="One exam plan, day by day")
async def get_plan(plan_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    plan = await _plan_or_404(db, plan_id)
    return await _full(db, plan["id"], (await _today(db))[0])


async def _replan(db: UserDB, plan: dict[str, Any]) -> dict[str, Any]:
    today, tz = await _today(db)
    _check_date(date.fromisoformat(str(plan["exam_date"])), today)
    tree = await _subject_tree(db, plan["context_id"], plan["subject_id"])
    await _calculate(db, plan, tree, today, tz)
    return await _full(db, plan["id"], today)


@router.patch("/exams/{plan_id}", summary="Change the date, time or days off; the plan is worked out again")
async def update_plan(plan_id: UUID, body: PlanUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    plan = await _plan_or_404(db, plan_id)
    values = body.model_dump(exclude_none=True, mode="json")
    if body.exam_date is not None:
        _check_date(body.exam_date, (await _today(db))[0])
    if values:
        plan = await repo.update_plan(db, plan["id"], values) or {**plan, **values}
    return await _replan(db, plan)


@router.post("/exams/{plan_id}/replan", summary="After missed days: work the plan out again from today")
async def replan(plan_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    return await _replan(db, await _plan_or_404(db, plan_id))


@router.patch("/exams/{plan_id}/tasks/{task_id}", summary="Tick a task; a studied topic is marked in the syllabus too")
async def tick_task(plan_id: UUID, task_id: UUID, body: TickIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    plan = await _plan_or_404(db, plan_id)
    task = await repo.tick(db, plan["id"], str(task_id), _now().isoformat() if body.done else None)
    if task is None:
        raise _not_found("Task")
    topic_status = None
    repair = (task.get("reason") or {}).get("key") == "rescue_weak"  # the topic was finished before
    if task["kind"] in ("study", "rescue") and task.get("topic_id") and not repair:
        parts = [t for t in await repo.tasks(db, [plan["id"]])
                 if t.get("topic_id") == task["topic_id"] and t["kind"] in ("study", "rescue")]
        topic_status = "completed" if all(t.get("done_at") for t in parts) else "in_progress"
        await curriculum_repo.set_topic_progress(db, UUID(task["topic_id"]), topic_status)
    return {"task": task, "topic_status": topic_status}


@router.delete("/exams/{plan_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete an exam plan")
async def delete_plan(plan_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    plan = await _plan_or_404(db, plan_id)
    await repo.delete_plan(db, plan["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)
