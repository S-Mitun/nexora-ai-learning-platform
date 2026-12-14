"""Explore tab of Labs (18R): "See how it works".

The explainers themselves run in the browser in our own tested engines (frontend/src/features/visuals/engine). The
server hands over the trained digit network, writes comparisons and topic diagrams that are proved by the student's
pages or an open source, and keeps what the student saves.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.api.deps import CurrentUser, UserDB
from app.api.v1.revision import _context, _place
from app.assistant import repo as chat_repo
from app.assistant import service as assistant
from app.core.errors import AppError
from app.practice import questions as qs
from app.providers.base import ProviderError
from app.providers.registry import get_groq_services, get_practice_llm, get_sarvam
from app.repositories import events
from app.visuals import compare, diagram, digits, repo

router = APIRouter(prefix="/visuals")
logger = logging.getLogger("nexora.visuals")

COMPARISONS_PER_DAY = 30  # the free AI allowance is shared by everyone
DIAGRAMS_PER_DAY = 40
Level = Literal["easy", "moderate", "difficult", "advanced"]
Lang = Literal["en", "ta", "te"]
VisualId = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{1,39}$")]


class CompareIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    a: str = Field(min_length=1, max_length=80)
    b: str = Field(min_length=1, max_length=80)
    kind: Literal["versus", "old_new"] = "versus"
    level: Level = "moderate"
    language: Lang = "en"
    subject_id: UUID | None = None
    topic_id: UUID | None = None

    @field_validator("a", "b")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if not qs.norm(v):
            raise ValueError("name a thing")
        return v

    @model_validator(mode="after")
    def _different(self) -> CompareIn:
        if qs.norm(self.a) == qs.norm(self.b):
            raise ValueError("name two different things")
        return self


class DiagramIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_id: UUID
    kind: Literal["flow", "parts"] = "flow"
    level: Level = "moderate"
    language: Lang = "en"


class SaveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    visual_id: VisualId
    level: Level = "moderate"
    example: str = Field(default="", max_length=40, pattern=r"^[A-Za-z0-9_]*$")
    formula: str | None = Field(default=None, max_length=200)
    subject_id: UUID | None = None
    topic_id: UUID | None = None


# ----------------------------------------------------------------- helpers
async def _log(db: UserDB, context_id: str, event: str, subject_id: str | None, title: str, entity_id: str) -> None:
    try:
        await events.log_event(db, context_id=context_id, event_type=event, subject_id=subject_id,
                               entity_type="visual", entity_id=entity_id, payload={"title": title[:120]})
    except Exception as exc:  # noqa: BLE001 - the row is saved; activity is a convenience
        logger.info("visual activity not recorded: %s", exc)


async def _allowance(db: UserDB, table: str, context_id: str, limit: int, what: str) -> None:
    if await repo.made_since(db, table, context_id, chat_repo.today_start_utc()) >= limit:
        raise AppError("DAILY_LIMIT", f"Daily limit reached ({limit} {what}). It resets at midnight.",
                       status.HTTP_429_TOO_MANY_REQUESTS)


def _llm() -> Any:
    llm = get_practice_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "The AI is not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    return llm


def _busy(exc: ProviderError) -> AppError:
    logger.info("visuals: AI unavailable: %s", exc)
    return AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                    status.HTTP_503_SERVICE_UNAVAILABLE)


async def _remove(db: UserDB, table: str, row_id: UUID, name: str) -> Response:
    if not await repo.remove(db, table, str(row_id)):
        raise AppError("NOT_FOUND", f"{name} not found.", status.HTTP_404_NOT_FOUND)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------- the digit network
@router.get("/cnn", summary="Weights of our own digit network and a few test digits, or: not installed")
async def digit_network(_: CurrentUser) -> dict[str, Any]:
    return await asyncio.to_thread(digits.load)


# ----------------------------------------------------------------- comparisons
@router.get("/comparisons", summary="Your comparisons, newest first")
async def list_comparisons(_: CurrentUser, db: UserDB, subject_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    return {"comparisons": await repo.rows(db, "visual_comparisons", repo.COMPARISON, ctx["id"],
                                           subject_id=str(subject_id) if subject_id else None)}


@router.post("/comparisons", status_code=status.HTTP_201_CREATED,
             summary="Compare two things: every cell is proved by your pages or an open source, or is empty")
async def make_comparison(body: CompareIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], body.subject_id, body.topic_id)
    await _allowance(db, "visual_comparisons", ctx["id"], COMPARISONS_PER_DAY, "comparisons")
    llm = _llm()
    groq = get_groq_services()
    if groq is not None:
        verdict = await assistant.check_question(groq, f"Compare {body.a} and {body.b}")
        if verdict is not None and getattr(verdict, "violation", False):
            raise AppError("NOT_STUDY", "This does not look like something to study. Try other words.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
    subject = await db.select_one("subjects", {"select": "id,name", "id": f"eq.{place['subject_id']}"}) \
        if place["subject_id"] else None
    try:
        found = await compare.gather(db, a=body.a, b=body.b, subject=subject, topic_id=place["topic_id"],
                                     level=body.level, groq=groq)
        made = await compare.write(a=body.a, b=body.b, kind=body.kind, level=body.level, language=body.language,
                                   sources=found["sources"], llm=llm, groq=groq, sarvam=get_sarvam())
    except compare.NothingFound as exc:
        raise AppError("NOTHING_FOUND", f"Nothing was found about {exc.name}, in your pages or in open sources.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT, details={"name": exc.name}) from exc
    except ProviderError as exc:
        raise _busy(exc) from exc
    if not made["rows"]:
        raise AppError("NOTHING_PROVED", "No point of comparison could be proved from the sources. Try other names.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT, details={"rejected": made["rejected"]})
    saved = await repo.add_comparison(db, {
        "context_id": ctx["id"], **place, "kind": body.kind, "a": body.a, "b": body.b, "level": body.level,
        "language": made["language"], "rows": made["rows"],
        "sources": compare.public_sources(made["rows"], found["sources"], found["hits"]),
        "level_match": found["level_match"]})
    await _log(db, ctx["id"], "visual.comparison_made", place["subject_id"], f"{body.a}, {body.b}", saved["id"])
    return {"comparison": saved, "rejected": made["rejected"]}


@router.delete("/comparisons/{comparison_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a comparison")
async def delete_comparison(comparison_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    return await _remove(db, "visual_comparisons", comparison_id, "Comparison")


# ----------------------------------------------------------------- topic diagrams
@router.get("/diagrams", summary="Your topic diagrams, by subject or topic")
async def list_diagrams(_: CurrentUser, db: UserDB, subject_id: UUID | None = None,
                        topic_id: UUID | None = None) -> dict[str, Any]:
    ctx = await _context(db)
    return {"diagrams": await repo.rows(db, "topic_diagrams", repo.DIAGRAM, ctx["id"], order="updated_at.desc",
                                        subject_id=str(subject_id) if subject_id else None,
                                        topic_id=str(topic_id) if topic_id else None)}


@router.post("/diagrams", status_code=status.HTTP_201_CREATED,
             summary="Draw a topic from its page: the steps of how it works, or the parts it consists of")
async def make_diagram(body: DiagramIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], None, body.topic_id)
    if not place["subject_id"]:
        raise AppError("NOT_FOUND", "This topic has no subject.", status.HTTP_404_NOT_FOUND)
    topic = await db.select_one("syllabus_topics", {"select": "id,title", "id": f"eq.{body.topic_id}"})
    article = diagram.nearest(await repo.articles(db, str(body.topic_id)), body.level)
    if topic is None or article is None:
        raise AppError("NO_ARTICLE", "This topic has no page yet. Open the topic first, then draw it.",
                       status.HTTP_409_CONFLICT)
    await _allowance(db, "topic_diagrams", ctx["id"], DIAGRAMS_PER_DAY, "diagrams")
    llm = _llm()
    text = diagram.article_text(article["content"], body.kind)
    try:
        got = await diagram.plan(llm, title=topic["title"], article=text, kind=body.kind, level=body.level)
    except ProviderError as exc:
        raise _busy(exc) from exc
    if not got["parts"]:
        raise AppError("NOTHING_PROVED", "The topic page does not describe this clearly enough to draw it. Try the "
                       "other kind.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    language = body.language
    if language != "en" and not await diagram.translate(get_sarvam(), got["parts"], got["links"], language):
        language = "en"
    saved = await repo.save_diagram(db, {
        "context_id": ctx["id"], **place, "kind": body.kind, "title": topic["title"][:300], "level": body.level,
        "article_level": article["level"], "language": language, "parts": got["parts"], "links": got["links"],
        "code": diagram.to_mermaid(body.kind, topic["title"], got["parts"], got["links"])})
    await _log(db, ctx["id"], "visual.diagram_made", place["subject_id"], topic["title"], saved["id"])
    return {"diagram": saved}


@router.delete("/diagrams/{diagram_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a topic diagram")
async def delete_diagram(diagram_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    return await _remove(db, "topic_diagrams", diagram_id, "Diagram")


# ----------------------------------------------------------------- saved visuals
@router.get("/saved", summary="The visuals you saved")
async def list_saved(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    return {"visuals": await repo.rows(db, "saved_visuals", repo.SAVED, ctx["id"])}


@router.post("/saved", status_code=status.HTTP_201_CREATED, summary="Save a visual with its level and example")
async def save_visual(body: SaveIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], body.subject_id, body.topic_id)
    saved = await repo.save_visual(db, {"context_id": ctx["id"], **place, "visual_id": body.visual_id,
                                        "level": body.level, "example": body.example,
                                        "formula": " ".join((body.formula or "").split())})
    return {"visual": {k: saved.get(k) for k in repo.SAVED.split(",")}}


@router.delete("/saved/{saved_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Remove a saved visual")
async def remove_saved(saved_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    return await _remove(db, "saved_visuals", saved_id, "Saved visual")
