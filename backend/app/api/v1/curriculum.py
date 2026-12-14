"""Curriculum & Syllabus hub: curriculum profile, syllabus import (parse → preview), coverage overview."""

from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, File, Form, UploadFile, status
from fastapi.concurrency import run_in_threadpool

from app.api.deps import CurrentUser, UserDB
from app.api.limits import ai_route
from app.core.errors import AppError
from app.curriculum.extract import MAX_SYLLABUS_BYTES, ExtractionError, extract_syllabus_text
from app.curriculum.matching import suggest
from app.curriculum.parser import parse_syllabus
from app.providers.registry import get_llm
from app.repositories import academics as academics_repo
from app.repositories import curriculum as repo
from app.services import ai_budget
from app.services import curriculum as service
from app.services.academics import shape_context

router = APIRouter(prefix="/curriculum")


async def _active_context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Create an academic context first.", status.HTTP_409_CONFLICT)
    return ctx


@router.get("/overview", summary="Curriculum profile + per-subject syllabus coverage of the active context")
async def overview(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _active_context(db)
    subjects = await repo.overview(db, UUID(ctx["id"]))
    with_syllabus = [s for s in subjects if s.get("version_id")]
    return {
        "context": shape_context(ctx),
        "regulation": ctx.get("regulation"),
        "subjects": subjects,
        "totals": {
            "subjects": len(subjects),
            "with_syllabus": len(with_syllabus),
            "units": sum(s["units"] for s in with_syllabus),
            "topics": sum(s["topics"] for s in with_syllabus),
            "completed": sum(s["completed"] for s in with_syllabus),
            "outcomes": sum(s["outcomes"] for s in with_syllabus),
        },
    }


@router.post("/parse", dependencies=[ai_route("syllabus", budget=False)],
             summary="Parse a syllabus (file or pasted text) into a reviewable structure (nothing is saved)")
async def parse(
    _: CurrentUser,
    db: UserDB,
    file: Annotated[UploadFile | None, File(description="PDF, DOCX or TXT syllabus (≤10 MB)")] = None,
    text: Annotated[str | None, Form(max_length=200_000)] = None,
) -> dict[str, Any]:
    if file is None and not (text and text.strip()):
        raise AppError(
            "NO_INPUT", "Upload a syllabus file or paste the syllabus text.", status.HTTP_422_UNPROCESSABLE_CONTENT
        )
    filename = None
    pages: list[dict[str, Any]] = []
    extraction_warnings: list[str] = []
    if file is not None:
        data = await file.read(MAX_SYLLABUS_BYTES + 1)
        try:
            # May run OCR on pages without a text layer (CPU-bound) — keep it off the event loop.
            extracted = await run_in_threadpool(extract_syllabus_text, data)
        except ExtractionError as exc:
            raise AppError("UNREADABLE_SYLLABUS", str(exc), status.HTTP_422_UNPROCESSABLE_CONTENT) from exc
        source_text, filename = extracted.text, (file.filename or "syllabus")[:255]
        pages = [r.to_dict() for r in extracted.page_reports]
        extraction_warnings = list(extracted.warnings)
    else:
        source_text = text or ""

    result = parse_syllabus(source_text)
    courses = [c.to_dict() for c in result.courses]
    method = "rules"
    warnings = extraction_warnings + list(result.warnings)
    needs_ai = not any(c["units"] for c in courses) and not await ai_budget.is_used_up(db)
    if needs_ai and await service.safe_for_ai(source_text, warnings):
        structured = await service.structure_with_llm(get_llm(), source_text)
        if structured is not None:
            method = "ai"
            warnings = extraction_warnings + [
                "No unit structure found, so AI structured it. Check every unit."
            ]
            courses = [
                {
                    "course_code": structured.get("course_code"),
                    "course_title": structured.get("course_title"),
                    "regulation": result.regulation,
                    "units": structured.get("units", []),
                    "outcomes": structured.get("outcomes", []),
                    "warnings": [],
                    "topic_count": sum(len(u.get("topics", [])) for u in structured.get("units", [])),
                    "objectives": [],
                    "practicals": [],
                    "resources": [],
                }
            ]

    ctx = await _active_context(db)
    subjects = await repo.list_subjects(db, UUID(ctx["id"]))
    suggestions = suggest(courses, subjects, ctx.get("regulation"))
    return {
        "method": method,
        "regulation": result.regulation,
        "context_regulation": ctx.get("regulation"),
        "source_filename": filename,
        "pages": pages,
        "source_text": source_text,
        "warnings": warnings,
        "courses": courses,
        "suggestions": [s.__dict__ for s in suggestions],
    }
