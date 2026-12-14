"""Past papers (21R), in the Subjects hub: mark a file as an old exam, see which topics carry the marks, correct it."""

from __future__ import annotations

import asyncio
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.api.limits import limited
from app.api.v1.revision import _context
from app.core.errors import AppError
from app.papers import service
from app.repositories import events
from app.worker import queue

router = APIRouter(prefix="/papers")


class PaperIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    material_id: UUID
    year: int | None = Field(default=None, ge=1950, le=2100)
    session: str | None = Field(default=None, max_length=60)


class PaperUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    year: int | None = Field(default=None, ge=1950, le=2100)
    session: str | None = Field(default=None, max_length=60)


class QuestionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_id: UUID | None = None  # null: no topic of the syllabus fits
    marks: float | None = Field(default=None, gt=0, le=100)


def shape(p: dict[str, Any], asked: list[dict[str, Any]]) -> dict[str, Any]:
    mine = [q for q in asked if q["paper_id"] == p["id"]]
    file = p.get("materials") or {}
    return {**{k: p.get(k) for k in ("id", "subject_id", "material_id", "year", "session", "status", "total_marks",
                                     "read_by", "read_at")},
            "title": file.get("title") or "", "file_status": file.get("status"), "questions": len(mine),
            "matched": sum(q["topic_id"] is not None for q in mine), "to_check": sum(service.to_check(q) for q in mine)}


async def _paper(db: UserDB, paper_id: UUID) -> dict[str, Any]:
    ctx = await _context(db)
    row = await db.select_one("past_papers", {"select": service.PAPER, "id": f"eq.{paper_id}",
                                              "context_id": f"eq.{ctx['id']}"})
    if row is None:
        raise AppError("NOT_FOUND", "Past paper not found.", status.HTTP_404_NOT_FOUND)
    return row


async def _queue(db: UserDB, paper_id: str) -> None:
    await queue.enqueue(db, "read_past_paper", {"paper_id": paper_id}, dedupe=f"paper:{paper_id}")


@router.get("", summary="The past papers of a subject, and how many marks each topic carried in them")
async def list_papers(subject_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    if not await db.select_one("subjects", {"select": "id", "id": f"eq.{subject_id}",
                                            "context_id": f"eq.{ctx['id']}"}):
        raise AppError("NOT_FOUND", "Subject not found in your current course.", status.HTTP_404_NOT_FOUND)
    rows = await service.papers(db, ctx["id"], str(subject_id))
    asked, (_name, topics) = await asyncio.gather(
        service.questions(db, [p["id"] for p in rows]), service.syllabus(db, ctx["id"], str(subject_id)))
    return {"papers": [shape(p, asked) for p in rows], "weights": service.weigh(rows, asked, topics),
            "topics": topics}


@router.post("", status_code=status.HTTP_201_CREATED, dependencies=[limited("past_paper", 10)],
             summary="Mark one of your files as a past paper; its questions are read in the background")
async def add_paper(body: PaperIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context(db)
    file = await db.select_one("materials", {
        "select": "id,title,subject_id,status,deleted_at", "id": f"eq.{body.material_id}",
        "context_id": f"eq.{ctx['id']}", "deleted_at": "is.null"})
    if file is None:
        raise AppError("NOT_FOUND", "File not found in your current course.", status.HTTP_404_NOT_FOUND)
    if not file.get("subject_id"):
        raise AppError("NO_SUBJECT", "Choose a subject for this file first.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    if await db.select_one("past_papers", {"select": "id", "material_id": f"eq.{body.material_id}"}):
        raise AppError("ALREADY_MARKED", "This file is already marked as a past paper.", status.HTTP_409_CONFLICT)
    made = (await db.insert("past_papers", {
        "context_id": ctx["id"], "subject_id": file["subject_id"], "material_id": file["id"], "year": body.year,
        "session": " ".join((body.session or "").split()) or None, "status": "waiting", "sections": []}))[0]
    await _queue(db, made["id"])
    await events.log_event(db, context_id=ctx["id"], event_type="material.past_paper", subject_id=file["subject_id"],
                           entity_type="material", entity_id=file["id"], payload={"title": file["title"][:120]})
    return {"paper": shape({**made, "materials": file}, [])}


@router.get("/{paper_id}", summary="One past paper with its questions, marks and topics")
async def get_paper(paper_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _paper(db, paper_id)
    asked = await service.questions(db, [row["id"]])
    return {"paper": shape(row, asked), "questions": [{**q, "to_check": service.to_check(q)} for q in asked]}


@router.patch("/{paper_id}", summary="Change the year or session of a past paper")
async def update_paper(paper_id: UUID, body: PaperUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _paper(db, paper_id)
    values = {k: v for k, v in body.model_dump().items() if k in body.model_fields_set}
    if values:
        await db.update("past_papers", values, {"id": f"eq.{row['id']}", "select": "id"})
    return {"paper": shape({**row, **values}, await service.questions(db, [row["id"]]))}


@router.post("/{paper_id}/read", status_code=status.HTTP_202_ACCEPTED, dependencies=[limited("past_paper", 10)],
             summary="Read the paper again; topics you corrected stay")
async def read_again(paper_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _paper(db, paper_id)
    await db.update("past_papers", {"status": "waiting"}, {"id": f"eq.{row['id']}", "select": "id"})
    await _queue(db, row["id"])
    return {"status": "waiting"}


@router.delete("/{paper_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="No longer treat this file as a past paper (the file stays)")
async def remove_paper(paper_id: UUID, _: CurrentUser, db: UserDB) -> Response:
    row = await _paper(db, paper_id)
    await db.delete("past_papers", {"id": f"eq.{row['id']}"})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/questions/{question_id}", summary="Correct the topic or the marks of a question")
async def update_question(question_id: UUID, body: QuestionUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    q = await db.select_one("past_paper_questions", {"select": service.QUESTION, "id": f"eq.{question_id}"})
    if q is None:
        raise AppError("NOT_FOUND", "Question not found.", status.HTTP_404_NOT_FOUND)
    paper = await _paper(db, UUID(q["paper_id"]))
    values: dict[str, Any] = {"match_by": "student", "confidence": 1.0}
    if "marks" in body.model_fields_set:
        values["marks"] = body.marks
    if "topic_id" in body.model_fields_set:
        if body.topic_id is not None:
            _name, topics = await service.syllabus(db, paper["context_id"], paper["subject_id"])
            if str(body.topic_id) not in {t["id"] for t in topics}:
                raise AppError("WRONG_SUBJECT", "Choose a topic of this subject's syllabus.",
                               status.HTTP_422_UNPROCESSABLE_CONTENT)
        values["topic_id"] = str(body.topic_id) if body.topic_id else None
    await db.update("past_paper_questions", values, {"id": f"eq.{q['id']}", "select": "id"})
    return {"question": {**q, **values, "to_check": False}}
