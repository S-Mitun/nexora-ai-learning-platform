"""Notes studio (14R): the student's own notes, quick notes, AI notes from their materials, saved assistant answers.

Every change keeps the previous version (restore any of the last 30). Notes live in the active workspace and may
belong to a subject and a syllabus topic.
"""

from __future__ import annotations

import logging
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.assistant import repo as chat_repo
from app.core.errors import AppError
from app.notes import generate as writer
from app.notes import repo, search
from app.providers.base import ProviderError
from app.providers.registry import get_groq_services, get_llm, get_sarvam
from app.repositories import academics as academics_repo
from app.repositories import events

router = APIRouter(prefix="/notes")
logger = logging.getLogger("nexora.notes")

AI_NOTES_PER_DAY = 30
Format = Literal["detailed", "revision", "summary", "glossary", "formulas", "comparison", "examples"]
Lang = Literal["en", "ta", "te"]


class NoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="Untitled note", min_length=1, max_length=200)
    body: str = Field(default="", max_length=100000)
    kind: Literal["mine", "quick"] = "mine"
    subject_id: UUID | None = None
    topic_id: UUID | None = None


class NoteUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    body: str | None = Field(default=None, max_length=100000)
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    pinned: bool | None = None


class GenerateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_id: UUID | None = None
    subject_id: UUID | None = None
    format: Format = "detailed"
    language: Lang = "en"


class FromAnswerIn(BaseModel):
    message_id: UUID


async def _context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Choose your class or course first.", status.HTTP_409_CONFLICT)
    return ctx


async def _note_or_404(db: UserDB, note_id: UUID) -> dict[str, Any]:
    note = await repo.get_note(db, str(note_id))
    if note is None:
        raise AppError("NOT_FOUND", "Note not found.", status.HTTP_404_NOT_FOUND)
    return note


async def _place(db: UserDB, context_id: str, subject_id: Any, topic_id: Any) -> dict[str, Any]:
    """Subject must be in this workspace; a topic sets its subject; a topic of another subject is refused."""
    out: dict[str, Any] = {}
    topic = None
    if topic_id:
        topic = await db.select_one("syllabus_topics", {"select": "id,title,syllabus_versions(subject_id)",
                                                        "id": f"eq.{topic_id}"})
        if not topic:
            raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
    topic_subject = ((topic or {}).get("syllabus_versions") or {}).get("subject_id")
    subject_id = subject_id or topic_subject
    if subject_id:
        if not await db.select_one("subjects", {"select": "id", "id": f"eq.{subject_id}",
                                                "context_id": f"eq.{context_id}"}):
            raise AppError("WRONG_CONTEXT", "That subject is not in your current course.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
        if topic_subject and str(topic_subject) != str(subject_id):
            raise AppError("WRONG_SUBJECT", "That topic belongs to another subject.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
    out["subject_id"] = str(subject_id) if subject_id else None
    out["topic_id"] = str(topic_id) if topic_id else None
    return out


async def _log(db: UserDB, note: dict[str, Any], how: str) -> None:
    try:
        await events.log_event(db, context_id=note["context_id"], event_type=f"note.{how}",
                               subject_id=note.get("subject_id"), entity_type="note", entity_id=note["id"],
                               payload={"title": note["title"][:120]})
    except Exception as exc:  # noqa: BLE001 — the note is saved; activity is a convenience
        logger.info("note activity not recorded: %s", exc)


@router.get("", summary="Your notes in the current course (filter by subject, topic, kind; search)")
async def list_notes(
    _: CurrentUser, db: UserDB, subject_id: UUID | None = None, topic_id: UUID | None = None,
    kind: Literal["all", "ai", "mine"] = "all", q: str | None = Query(default=None, max_length=100),
) -> dict[str, Any]:
    ctx = await _context(db)
    filters = {"subject_id": str(subject_id) if subject_id else None,
               "topic_id": str(topic_id) if topic_id else None, "kind": None if kind == "all" else kind}
    q = " ".join((q or "").split())
    if not q:
        return {"notes": await repo.list_notes(db, ctx["id"], **filters)}
    # A search: words and meaning, fused (14R part 2); only notes the filters allow.
    allowed = await repo.list_notes(db, ctx["id"], **filters)
    word_ids = [n["id"] for n in await repo.list_notes(db, ctx["id"], **filters, q=q)]
    meaning = await search.meaning_hits(db, ctx["id"], q, sarvam=get_sarvam())
    return {"notes": search.rank(allowed, word_ids, meaning)}


@router.get("/overview", summary="How many notes per subject (My Learning → Saved knowledge)")
async def notes_overview(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    return await repo.overview(db, ctx["id"])


@router.post("", status_code=status.HTTP_201_CREATED, summary="Write a note (or a one-click quick note)")
async def create_note(body: NoteIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    place = await _place(db, ctx["id"], body.subject_id, body.topic_id)
    note = await repo.create_note(db, {"context_id": ctx["id"], "title": " ".join(body.title.split()),
                                       "body": body.body, "kind": body.kind, **place})
    await _log(db, note, "created")
    return {"note": note}


@router.get("/{note_id}", summary="A note with its sources")
async def get_note(note_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    return {"note": await _note_or_404(db, note_id)}


@router.patch("/{note_id}", summary="Edit a note (the previous version is kept)")
async def update_note(note_id: UUID, body: NoteUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    note = await _note_or_404(db, note_id)
    values = body.model_dump(exclude_unset=True)
    if "title" in values:
        values["title"] = " ".join(values["title"].split())
    if "subject_id" in values or "topic_id" in values:
        values.update(await _place(db, note["context_id"], values.get("subject_id", note.get("subject_id")),
                                   values.get("topic_id", None if "subject_id" in values else note.get("topic_id"))))
    changed = any(k in values and values[k] != note.get(k) for k in ("title", "body"))
    if changed:
        await repo.save_version(db, note)
    updated = await repo.update_note(db, note["id"], values) if values else note
    return {"note": updated}


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a note and its versions")
async def delete_note(note_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    note = await _note_or_404(db, note_id)
    await repo.delete_note(db, note["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{note_id}/versions", summary="Earlier versions of a note, newest first")
async def note_versions(note_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    note = await _note_or_404(db, note_id)
    return {"versions": await repo.versions(db, note["id"])}


@router.post("/{note_id}/versions/{version_id}/restore", summary="Bring back an earlier version (now kept too)")
async def restore_version(note_id: UUID, version_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    note = await _note_or_404(db, note_id)
    old = next((v for v in await repo.versions(db, note["id"]) if v["id"] == str(version_id)), None)
    if old is None:
        raise AppError("NOT_FOUND", "Version not found.", status.HTTP_404_NOT_FOUND)
    await repo.save_version(db, note)
    return {"note": await repo.update_note(db, note["id"], {"title": old["title"], "body": old["body"]})}


@router.post("/generate", status_code=status.HTTP_201_CREATED,
             summary="AI notes from your materials in a chosen format, cited to the page")
async def generate_note(body: GenerateIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    if not body.topic_id and not body.subject_id:
        raise AppError("CHOOSE_TOPIC", "Choose a subject or a topic first.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    place = await _place(db, ctx["id"], body.subject_id, body.topic_id)
    if await repo.ai_notes_today(db, chat_repo.today_start_utc()) >= AI_NOTES_PER_DAY:
        raise AppError("DAILY_LIMIT", f"You have made {AI_NOTES_PER_DAY} AI notes today — the limit that keeps the "
                       "free AI service available for everyone. It resets at midnight.",
                       status.HTTP_429_TOO_MANY_REQUESTS)
    llm = get_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "AI notes are not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)
    topic = await db.select_one("syllabus_topics", {"select": "id,title", "id": f"eq.{place['topic_id']}"}) \
        if place["topic_id"] else None
    subject = await db.select_one("subjects", {"select": "id,name", "id": f"eq.{place['subject_id']}"}) \
        if place["subject_id"] else None
    try:
        made = await writer.write_note(db, topic=topic, subject=subject, fmt=body.format, language=body.language,
                                       llm=llm, groq=get_groq_services(), sarvam=get_sarvam())
    except writer.NotEnoughMaterial as exc:
        raise AppError("NOT_ENOUGH_MATERIAL", "Your materials do not cover this yet. Upload a book or slides for it "
                       "and link them to the topic, then try again.", status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
    except ProviderError as exc:
        raise AppError("AI_BUSY", "The AI service is busy right now. Try again in a minute.",
                       status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    note = await repo.create_note(db, {"context_id": ctx["id"], **place, "title": made["title"], "body": made["body"],
                                       "kind": "ai", "format": body.format, "language": body.language,
                                       "sources": made["sources"]})
    await _log(db, note, "generated")
    return {"note": note, "grounding": made["grounding"]}


@router.post("/from-answer", status_code=status.HTTP_201_CREATED,
             summary="Save an AI Study Assistant answer as a note, with its sources")
async def from_answer(body: FromAnswerIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    msg = await db.select_one("chat_messages", {"select": "id,session_id,role,content,sources,grounding,asked_with,"
                                                          "question", "id": f"eq.{body.message_id}"})
    if not msg or msg["role"] != "assistant" or msg.get("grounding") in ("blocked", "error", "none"):
        raise AppError("NOT_FOUND", "That answer cannot be saved.", status.HTTP_404_NOT_FOUND)
    # one note per answer: saving it again (after a reload, a double click) opens the note already made
    if existing := await repo.note_from_message(db, msg["id"]):
        return {"note": existing, "existing": True}
    chat = await chat_repo.get_session(db, msg["session_id"])
    if chat is None:
        raise AppError("NOT_FOUND", "Chat not found.", status.HTTP_404_NOT_FOUND)
    question = " ".join((msg.get("question") or chat.get("title") or "Saved answer").split())
    asked = msg.get("asked_with") or {}
    try:
        note = await repo.create_note(db, {
            "context_id": chat["context_id"], "subject_id": chat.get("subject_id"), "topic_id": chat.get("topic_id"),
            "title": question[:200] or "Saved answer", "body": msg["content"], "kind": "answer",
            "language": asked.get("language") or chat.get("language") or "en", "sources": msg.get("sources") or [],
            "from_message": msg["id"]})
    except Exception:
        if existing := await repo.note_from_message(db, msg["id"]):  # saved at the same moment by another click
            return {"note": existing, "existing": True}
        raise
    await _log(db, note, "saved")
    return {"note": note, "existing": False}
