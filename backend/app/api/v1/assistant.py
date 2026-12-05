"""AI Study Assistant (13R): conversations about the student's own materials, answers cited to the page.

`POST /assistant/chats/{id}/ask` streams Server-Sent Events:
  status {step} · sources {sources, evidence, scope, widened} · delta {text} · done {message, timings}
  · error {code, message}
`replace: true` regenerates (same question) or edits (new question) the last turn: it replaces the last question and
its answer.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.assistant import repo, service
from app.core.errors import AppError
from app.providers.registry import get_groq_services, get_llm, get_sarvam
from app.repositories import academics as academics_repo

router = APIRouter(prefix="/assistant")
logger = logging.getLogger("nexora.assistant.api")

Mode = Literal["grounded", "learning"]
Level = Literal["simple", "detailed", "technical", "exam"]
Lang = Literal["en", "ta", "te"]


class ChatIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    material_ids: list[UUID] = Field(default_factory=list, max_length=20)
    mode: Mode | None = None
    level: Level | None = None
    language: Lang | None = None


class ChatUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=120)
    subject_id: UUID | None = None
    topic_id: UUID | None = None
    material_ids: list[UUID] | None = Field(default=None, max_length=20)
    mode: Mode | None = None
    level: Level | None = None
    language: Lang | None = None


class AskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=2000)
    replace: bool = False  # regenerate / edit the last question


async def _context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Choose your class or course first.", status.HTTP_409_CONFLICT)
    return ctx


async def _chat_or_404(db: UserDB, chat_id: UUID) -> dict[str, Any]:
    chat = await repo.get_session(db, str(chat_id))
    if chat is None:
        raise AppError("NOT_FOUND", "Chat not found.", status.HTTP_404_NOT_FOUND)
    return chat


async def _focus(db: UserDB, context_id: str, values: dict[str, Any],
                 current_subject: str | None = None) -> dict[str, Any]:
    """Check the chosen subject, topic and files belong to the student (and the subject to this workspace)."""
    out: dict[str, Any] = {}
    subject = current_subject
    if "subject_id" in values:
        sid = values["subject_id"]
        if sid is not None and not await db.select_one(
                "subjects", {"select": "id", "id": f"eq.{sid}", "context_id": f"eq.{context_id}"}):
            raise AppError("WRONG_CONTEXT", "That subject is not in your current course.",
                           status.HTTP_422_UNPROCESSABLE_CONTENT)
        subject = out["subject_id"] = str(sid) if sid else None
    if "topic_id" in values:
        tid = values["topic_id"]
        out["topic_id"] = None
        if tid is not None:
            topic = await db.select_one("syllabus_topics", {"select": "id,syllabus_versions(subject_id)",
                                                            "id": f"eq.{tid}"})
            if not topic:
                raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
            topic_subject = (topic.get("syllabus_versions") or {}).get("subject_id")
            if subject and topic_subject and str(topic_subject) != str(subject):
                raise AppError("WRONG_SUBJECT", "That topic belongs to another subject.",
                               status.HTTP_422_UNPROCESSABLE_CONTENT)
            out["topic_id"] = str(tid)
            if topic_subject and not subject:
                out["subject_id"] = str(topic_subject)
    if values.get("material_ids") is not None:
        ids = sorted({str(m) for m in values["material_ids"]})
        if ids:
            rows = await db.select("materials", {"select": "id", "id": f"in.({','.join(ids)})",
                                                 "deleted_at": "is.null"})
            if len(rows) != len(ids):
                raise AppError("NOT_FOUND", "One of the chosen files is not in your library.",
                               status.HTTP_404_NOT_FOUND)
        out["material_ids"] = ids
    return out


@router.get("/chats", summary="Your conversations in the current course, newest first")
async def list_chats(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    return {"chats": await repo.list_sessions(db, ctx["id"])}


@router.post("/chats", status_code=status.HTTP_201_CREATED, summary="Start a conversation (optional focus)")
async def create_chat(body: ChatIn, user: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    profile = await db.select_one("user_profiles", {"select": "ai_language,ai_level,ai_mode", "id": f"eq.{user.id}"})
    profile = profile or {}
    values = body.model_dump(exclude_unset=True)
    focus = await _focus(db, ctx["id"], values)
    row = {"context_id": ctx["id"], "mode": body.mode or profile.get("ai_mode") or "grounded",
           "level": body.level or profile.get("ai_level") or "detailed",
           "language": body.language or profile.get("ai_language") or "en", **focus}
    return {"chat": await repo.create_session(db, row)}


@router.get("/chats/{chat_id}", summary="A conversation with all its messages and their sources")
async def get_chat(chat_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    chat = await _chat_or_404(db, chat_id)
    return {"chat": chat, "messages": await repo.messages(db, chat["id"])}


@router.patch("/chats/{chat_id}", summary="Rename, change focus, answer mode, explanation level or language")
async def update_chat(chat_id: UUID, body: ChatUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    chat = await _chat_or_404(db, chat_id)
    values = body.model_dump(exclude_unset=True)
    if "subject_id" in values and values["subject_id"] != chat.get("subject_id"):
        values.setdefault("topic_id", None)  # a new subject drops the old subject's topic …
        values.setdefault("material_ids", [])  # … and the files chosen from it
    focus = await _focus(db, chat["context_id"], values,
                         current_subject=None if "subject_id" in values else chat.get("subject_id"))
    plain = {k: values[k] for k in ("title", "mode", "level", "language") if k in values}
    if "title" in plain:
        plain["title"] = " ".join(plain["title"].split())
    updated = await repo.update_session(db, chat["id"], {**plain, **focus}) if (plain or focus) else chat
    return {"chat": updated}


@router.delete("/chats/{chat_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a conversation")
async def delete_chat(chat_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    chat = await _chat_or_404(db, chat_id)
    await repo.delete_session(db, chat["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _sse(event: str, data: Any) -> bytes:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, default=str)}\n\n".encode()


@router.post("/chats/{chat_id}/ask", summary="Ask a question; the answer streams as Server-Sent Events")
async def ask(chat_id: UUID, body: AskIn, _: CurrentUser, db: UserDB) -> StreamingResponse:
    question = " ".join(body.question.split())
    if len(question) < 2:
        raise AppError("QUESTION_TOO_SHORT", "Type a question first.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    chat, asked = await asyncio.gather(_chat_or_404(db, chat_id), repo.questions_today(db))
    if asked >= service.DAILY_QUESTIONS:
        raise AppError("DAILY_LIMIT", f"You have asked {service.DAILY_QUESTIONS} questions today — the limit that "
                       "keeps the free AI service available for everyone. It resets at midnight.",
                       status.HTTP_429_TOO_MANY_REQUESTS)
    llm = get_llm()
    if llm is None:
        raise AppError("AI_NOT_CONFIGURED", "The assistant is not set up on the server yet.",
                       status.HTTP_503_SERVICE_UNAVAILABLE)

    async def events() -> AsyncIterator[bytes]:
        try:
            async for e in service.ask(db, chat, question, llm=llm, groq=get_groq_services(), sarvam=get_sarvam(),
                                       replace=body.replace):
                yield _sse(e["event"], e["data"])
        except Exception as exc:  # noqa: BLE001 — the stream has started: report, never leave the screen hanging
            logger.exception("assistant stream failed: %s", exc)
            yield _sse("error", {"code": "ASSISTANT_FAILED", "message": service.TEXT["error"]["en"]})

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
