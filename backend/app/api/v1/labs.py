"""Virtual Labs hub (17R): "Learn by trying and seeing".

The built-in labs run in the browser in our own tested engines (frontend/src/features/labs/engine). The server keeps
the lab notebook (what the student predicted, what the engine computed, their explanation), the results per lab, and
the labs the AI designed for a topic. A designed lab is a checked LabSpec, so its predictions are computed again here
and the server's answer is the one that is saved. The same goes for questions of a lab in CHECKED.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.api.deps import CurrentUser, UserDB
from app.api.v1.practice import _scope
from app.api.v1.revision import _context, _place
from app.assistant import repo as chat_repo
from app.core.errors import AppError
from app.labs import design, expr, repo, spec, subnet
from app.practice import generate as practice_gen
from app.providers.base import ProviderError
from app.providers.registry import get_groq_services, get_practice_llm, get_sarvam
from app.repositories import events

router = APIRouter(prefix="/labs")
logger = logging.getLogger("nexora.labs")

Level = Literal["easy", "moderate", "difficult", "advanced"]
Lang = Literal["en", "ta", "te"]
LabKey = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{1,39}$")]
TOPIC_LAB = "topic_lab"  # lab_key of every lab the AI designed
DESIGNS_PER_DAY = 30  # the free AI allowance is shared by everyone
CHECKED = {"subnet": subnet.check}  # questions of these labs are marked here; the browser's verdict is not used


def _small(value: dict[str, Any] | None, limit: int) -> dict[str, Any] | None:
    """Only plain, short values: numbers, text, true or false, and lists of those, at most two deep."""
    def ok(v: Any, depth: int) -> bool:
        if v is None or isinstance(v, bool | int | float):
            return True
        if isinstance(v, str):
            return len(v) <= 2000
        if isinstance(v, list):
            return depth < 4 and len(v) <= 200 and all(ok(x, depth + 1) for x in v)
        if isinstance(v, dict):
            return depth < 4 and len(v) <= 60 and all(len(k) <= 60 and ok(x, depth + 1) for k, x in v.items())
        return False
    if value is not None and (not ok(value, 0) or len(str(value)) > limit):
        raise ValueError("too large")
    return value


class ExperimentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lab_key: LabKey
    kind: Literal["experiment", "question", "code"] = "experiment"
    level: Level = "moderate"
    help: Literal["full", "partial", "own"] | None = None
    title: str = Field(min_length=1, max_length=200)
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    topic_lab_id: UUID | None = None
    settings: dict[str, Any] = Field(default_factory=dict)
    prediction: dict[str, Any] | None = None
    result: dict[str, Any] = Field(default_factory=dict)
    correct: bool | None = None
    explanation: str | None = Field(default=None, max_length=4000)

    @field_validator("settings", "result")
    @classmethod
    def _size(cls, v: dict[str, Any]) -> dict[str, Any]:
        return _small(v, 12_000) or {}

    @field_validator("prediction")
    @classmethod
    def _prediction_size(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        return _small(v, 3_000)


class ExperimentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    explanation: str | None = Field(default=None, max_length=4000)


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lab_key: LabKey
    event: Literal["opened", "predicted", "observed"]
    level: Level | None = None
    subject_id: UUID | None = None


# ----------------------------------------------------------------- helpers
async def _log(db: UserDB, context_id: str, event: str, subject_id: str | None, payload: dict[str, Any],
               entity_id: str | None = None) -> None:
    try:
        await events.log_event(db, context_id=context_id, event_type=event, subject_id=subject_id, entity_type="lab",
                               entity_id=entity_id, payload=payload)
    except Exception as exc:  # noqa: BLE001 - the experiment is saved; activity is a convenience
        logger.info("lab activity not recorded: %s", exc)


async def _record(db: UserDB, context_id: str, lab_key: str, event: str, level: str | None, subject_id: str | None,
                  payload: dict[str, Any] | None = None) -> None:
    try:
        await repo.add_event(db, {"context_id": context_id, "lab_key": lab_key, "event": event, "level": level,
                                  "subject_id": subject_id, "payload": payload or {}})
    except Exception as exc:  # noqa: BLE001 - the same: never lose the student's work over a log line
        logger.info("lab event not recorded: %s", exc)


async def _experiment_or_404(db: UserDB, experiment_id: UUID) -> dict[str, Any]:
    row = await repo.get_experiment(db, str(experiment_id))
    if row is None:
        raise AppError("NOT_FOUND", "Experiment not found.", status.HTTP_404_NOT_FOUND)
    return row


async def _design_or_404(db: UserDB, design_id: UUID) -> dict[str, Any]:
    row = await repo.get_design(db, str(design_id))
    if row is None:
        raise AppError("NOT_FOUND", "Lab not found.", status.HTTP_404_NOT_FOUND)
    return row


def check_prediction(design: dict[str, Any], prediction: dict[str, Any]) -> dict[str, Any]:
    """A prediction in a designed lab, computed again in our engine: {result, correct}."""
    bad = AppError("BAD_PREDICTION", "This prediction does not belong to this lab.",
                   status.HTTP_422_UNPROCESSABLE_CONTENT)
    try:
        lab = spec.read(design["spec"])
        question = spec.Question.model_validate({k: prediction.get(k) for k in ("param", "start", "end", "output")})
        limits = {p.key: p for p in lab.params}
        settings = {k: float(v) for k, v in (prediction.get("values") or {}).items()}
        tried = [*settings.items(), (question.param, question.start), (question.param, question.end)]
        if not all(limits[k].min <= v <= limits[k].max for k, v in tried):
            raise bad
        result = spec.truth(lab, question, settings)
    except (ValueError, KeyError, TypeError, AttributeError, expr.ExprError) as exc:
        raise bad from exc
    return {"result": result, "correct": prediction.get("choice") == result["change"]}


def check_question(lab_key: str, settings: dict[str, Any], prediction: dict[str, Any] | None) -> dict[str, Any]:
    """The columns of an answer, computed again from its question: level, correct, result and the rest."""
    try:
        return CHECKED[lab_key](settings, prediction)
    except subnet.BadAnswer as exc:
        raise AppError("BAD_ANSWER", "This answer could not be read, so it was not saved.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except subnet.SubnetError as exc:
        raise AppError("BAD_TASK", "This question does not work out, so it was not saved.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT) from exc


# ----------------------------------------------------------------- the notebook
@router.get("/experiments", summary="My experiments: what you predicted, what happened, your explanation")
async def list_experiments(
    _: CurrentUser, db: UserDB, lab_key: LabKey | None = None, subject_id: UUID | None = None,
    topic_id: UUID | None = None, kind: Literal["experiment", "question", "code"] | None = None,
    limit: int = Query(default=30, ge=1, le=100), before: datetime | None = None, unfiled: bool = False,
) -> dict[str, Any]:
    """`unfiled`: with a subject, also the experiments in no subject (saved from All labs or a direct link)."""
    ctx = await _context(db)
    rows = await repo.experiments(db, ctx["id"], limit=limit, before=before.isoformat() if before else None,
                                  unfiled=unfiled, filters={
        "lab_key": lab_key, "subject_id": str(subject_id) if subject_id else None,
        "topic_id": str(topic_id) if topic_id else None, "kind": kind})
    return {"experiments": rows, "next_before": rows[-1]["created_at"] if len(rows) == limit else None}


@router.post("/experiments", status_code=status.HTTP_201_CREATED, summary="Save a result in the lab notebook")
async def save_experiment(body: ExperimentIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    row = body.model_dump(mode="json")
    row["checked_by"] = "browser"
    if body.topic_lab_id:
        design = await _design_or_404(db, body.topic_lab_id)
        if design["context_id"] != ctx["id"]:
            raise AppError("WRONG_CONTEXT", "That lab is not in your current course.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
        row |= {"lab_key": TOPIC_LAB, "subject_id": design["subject_id"], "topic_id": design["topic_id"],
                "level": design["level"]}
        if design["outcome"] == "model" and body.kind == "experiment" and body.prediction:
            row |= {**check_prediction(design, body.prediction), "checked_by": "server"}
    else:
        row |= await _place(db, ctx["id"], body.subject_id, body.topic_id)
        if body.kind == "question" and body.lab_key in CHECKED:
            row |= check_question(body.lab_key, body.settings, body.prediction)
    saved = await repo.add_experiment(db, {**row, "context_id": ctx["id"]})
    await _record(db, ctx["id"], row["lab_key"], "answered" if body.kind == "question" else "saved", row["level"],
                  row["subject_id"], {"correct": row["correct"], "help": row["help"]})
    await _log(db, ctx["id"], "lab.question_answered" if body.kind == "question" else "lab.experiment_saved",
               row["subject_id"], {"title": body.title[:120]}, saved["id"])
    return {"experiment": saved}


@router.patch("/experiments/{experiment_id}", summary="Change the title or your explanation")
async def update_experiment(experiment_id: UUID, body: ExperimentUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _experiment_or_404(db, experiment_id)
    values = body.model_dump(exclude_unset=True)
    if values.get("title", "") is None:
        del values["title"]
    if not values:
        return {"experiment": row}
    return {"experiment": await repo.update_experiment(db, row["id"], values) or {**row, **values}}


@router.delete("/experiments/{experiment_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete an experiment")
async def delete_experiment(experiment_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    row = await _experiment_or_404(db, experiment_id)
    await repo.delete_experiment(db, row["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _share(rows: list[dict[str, Any]]) -> dict[str, int]:
    """Right answers among those that could be marked."""
    marked = [r for r in rows if r["correct"] is not None]
    return {"total": len(marked), "right": sum(1 for r in marked if r["correct"])}


@router.get("/results", summary="Results per lab: predictions and questions, counted from your saved work")
async def results(_: CurrentUser, db: UserDB, subject_id: UUID | None = None, unfiled: bool = False) -> dict[str, Any]:
    """`unfiled`: with a subject, also the experiments in no subject."""
    ctx = await _context(db)
    rows = await repo.all_results(db, ctx["id"], str(subject_id) if subject_id else None, unfiled=unfiled)
    labs: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        labs[r["lab_key"]].append(r)
    return {
        "saved": len(rows),
        "predictions": _share([r for r in rows if r["kind"] == "experiment"]),
        "questions": _share([r for r in rows if r["kind"] == "question"]),
        "own_questions": _share([r for r in rows if r["kind"] == "question" and r["help"] == "own"]),
        "labs": [{"lab_key": key, "saved": len(mine), "last": mine[0]["created_at"],
                  "predictions": _share([r for r in mine if r["kind"] == "experiment"]),
                  "questions": _share([r for r in mine if r["kind"] == "question"])}
                 for key, mine in labs.items()],
    }


@router.post("/events", status_code=status.HTTP_204_NO_CONTENT, summary="Note that a lab was opened or run")
async def add_event(body: EventIn, _: CurrentUser, db: UserDB) -> Response:
    ctx = await _context(db)
    await _record(db, ctx["id"], body.lab_key, body.event, body.level,
                  str(body.subject_id) if body.subject_id else None)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------- labs the AI designs for a topic
class DesignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_id: UUID
    level: Level = "moderate"
    language: Lang = "en"
    subject_id: UUID | None = None
    unit_id: None = None  # the same fields as a practice scope


@router.get("/designs", summary="Labs made for your topics, and the topics where none fits")
async def list_designs(_: CurrentUser, db: UserDB, subject_id: UUID | None = None,
                       topic_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    rows = await repo.designs(db, ctx["id"], subject_id=str(subject_id) if subject_id else None,
                              topic_id=str(topic_id) if topic_id else None)
    return {"designs": rows}


@router.get("/designs/{design_id}", summary="One designed lab with its plan and the pages used")
async def get_design(design_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    return {"design": await _design_or_404(db, design_id)}


@router.delete("/designs/{design_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Delete a designed lab (saved experiments stay)")
async def delete_design(design_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    row = await _design_or_404(db, design_id)
    await repo.delete_design(db, row["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/designs", status_code=status.HTTP_201_CREATED,
             summary="Design a lab for a topic and level from your pages, or say that none fits")
async def make_design(body: DesignIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _scope(db, ctx["id"], body)  # type: ignore[arg-type]
    if await repo.designs_since(db, ctx["id"], chat_repo.today_start_utc()) >= DESIGNS_PER_DAY:
        raise AppError("DAILY_LIMIT", f"Daily limit reached ({DESIGNS_PER_DAY} labs). It resets at midnight.",
                       status.HTTP_429_TOO_MANY_REQUESTS)
    llm = get_practice_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "The lab designer is not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    groq = get_groq_services()
    subject_id, about = place["subject"]["id"], place["about"].replace(" \u2014 ", ": ")
    # a try counts even when the checks refuse the plan: it used the shared AI allowance
    await _record(db, ctx["id"], TOPIC_LAB, "designed", body.level, subject_id, {"topic_id": str(body.topic_id)})
    try:
        got = await practice_gen.gather_sources(db, about=about, level=body.level, topic_id=place["topic_id"],
                                                subject_id=subject_id, groq=groq, section=1)
        made = await design.plan(sources=got["sources"], about=about, level=body.level, llm=llm, groq=groq)
        lab, language = None, body.language
        if made["spec"] is not None:
            lab, language = await design.translated(get_sarvam(), made["spec"], body.language)
    except practice_gen.NotEnoughMaterial as exc:
        raise AppError("NOT_ENOUGH_MATERIAL", "Not enough to read on this topic. Upload a book or slides first.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except design.NotChecked as exc:
        raise AppError("LAB_NOT_CHECKED", "The plan did not pass our checks, so no lab is shown. Try another level "
                       "or a narrower topic.", status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except ProviderError as exc:
        raise AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    title = lab.title if lab else place["title"][:200]
    saved = await repo.save_design(db, {
        "context_id": ctx["id"], "subject_id": subject_id, "topic_id": place["topic_id"], "level": body.level,
        "language": language, "outcome": made["outcome"], "title": title, "reason": made["reason"],
        "spec": lab.model_dump(mode="json") if lab else None, "grounding": got["grounding"],
        "level_match": got["level_match"], "sources": design.cited_sources(lab, got["sources"], got["hits"])})
    if lab:
        await _log(db, ctx["id"], "lab.designed", subject_id, {"title": title[:120]}, saved["id"])
    return {"design": saved}
