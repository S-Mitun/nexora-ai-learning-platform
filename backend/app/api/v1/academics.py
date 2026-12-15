"""Academic identity: catalog, multi-context workspaces, onboarding, learning preferences."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Query, status
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.academics import official
from app.api.deps import CurrentUser, UserDB
from app.core import rate_limit
from app.core.errors import AppError
from app.providers.registry import get_groq_services, get_llm
from app.repositories import academics as repo
from app.repositories import events as events_repo
from app.services import academics as service
from app.services import ai_budget, syllabus_lookup

router = APIRouter(prefix="/academics")
prefs_router = APIRouter(prefix="/users/me")


class ContextOut(BaseModel):
    id: UUID
    title: str
    level_code: str
    level_name: str | None
    curriculum_id: UUID | None
    curriculum_name: str | None
    programme_id: UUID | None
    programme_name: str | None
    term_kind: str | None
    department_id: UUID | None
    department_name: str | None
    stream: str | None
    term: int | None
    institution: str | None
    regulation: str | None = None
    is_active: bool
    archived_at: datetime | None
    subject_count: int
    created_at: datetime
    updated_at: datetime


class OfficialCopy(BaseModel):
    """What onboarding did with one picked subject: its class's official syllabus copied, none to copy, or failed."""

    subject_id: UUID
    name: str
    status: Literal["copied", "none", "failed"]
    version_id: UUID | None = None


class CreatedContextOut(ContextOut):
    official: list[OfficialCopy] = []


class ContextCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level_code: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=160)
    curriculum_id: UUID | None = None
    custom_curriculum: str | None = Field(default=None, max_length=120)
    programme_id: UUID | None = None
    department_id: UUID | None = None
    stream: str | None = Field(default=None, max_length=60)
    term: int | None = Field(default=None, ge=1, le=20)
    institution: str | None = Field(default=None, max_length=160)
    regulation: str | None = Field(default=None, max_length=60)  # as the student typed it ("R2025", "2024 scheme")
    catalog_subject_ids: list[UUID] = Field(default_factory=list, max_length=60)
    custom_subjects: list[str] = Field(default_factory=list, max_length=60)

    @model_validator(mode="after")
    def _subjects_present(self) -> ContextCreate:
        self.custom_subjects = [s.strip()[:160] for s in self.custom_subjects if s.strip()]
        if not self.catalog_subject_ids and not self.custom_subjects:
            raise ValueError("choose or add at least one subject")
        return self


class ContextUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=160)
    institution: str | None = Field(default=None, max_length=160)
    regulation: str | None = Field(default=None, max_length=60)


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reading_notes: bool
    practice_assessment: bool
    interactive_visual: bool

    @model_validator(mode="after")
    def _at_least_one(self) -> Preferences:
        if not (self.reading_notes or self.practice_assessment or self.interactive_visual):
            raise ValueError("at least one learning preference must stay enabled")
        return self


class PreferencesOut(Preferences):
    updated_at: datetime


async def _context_or_404(db: UserDB, context_id: UUID) -> dict[str, Any]:
    row = await repo.get_context(db, context_id)
    if row is None:
        raise AppError("NOT_FOUND", "Academic context not found.", status.HTTP_404_NOT_FOUND)
    return row


# ----------------------------------------------------------------- catalog
@router.get("/catalog", summary="Levels, boards/universities, programmes and departments")
async def get_catalog(_: CurrentUser, db: UserDB) -> dict[str, list[dict[str, Any]]]:
    return await repo.catalog(db)


@router.get("/catalog/subjects",
            summary="The official 2026-27 subjects for a board/university/exam, programme, department, term, stream")
async def get_catalog_subjects(
    _: CurrentUser, db: UserDB,
    programme_id: UUID,
    curriculum_id: UUID | None = None,
    department_id: UUID | None = None,
    stream: str | None = Query(default=None, max_length=60),
    term: int | None = Query(default=None, ge=1, le=20),
) -> dict[str, Any]:
    return await service.suggested_subjects(db, programme_id, curriculum_id, department_id, stream, term)


class LookupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    curriculum: str = Field(min_length=2, max_length=120)
    programme: str | None = Field(default=None, max_length=120)
    department: str | None = Field(default=None, max_length=120)
    stream: str | None = Field(default=None, max_length=60)
    term: str | None = Field(default=None, max_length=40)
    regulation: str | None = Field(default=None, max_length=40)


@router.post("/catalog/lookup", summary="Find the official subject list on the web (student confirms before use)")
async def lookup_subjects(body: LookupIn, user: CurrentUser, db: UserDB) -> dict[str, Any]:
    await asyncio.gather(
        rate_limit.enforce(db, str(user.id), "syllabus_lookup", syllabus_lookup.LOOKUPS_PER_HOUR, 3600,
                           code="LOOKUP_LIMIT", message="You have looked up many syllabi in a short time."),
        ai_budget.check(db))
    return await syllabus_lookup.lookup(get_groq_services(), get_llm(), body.model_dump())


# ----------------------------------------------------------------- contexts
@router.get("/contexts", response_model=list[ContextOut], summary="All academic contexts (active first)")
async def list_contexts(_: CurrentUser, db: UserDB) -> list[dict[str, Any]]:
    return [service.shape_context(r) for r in await repo.list_contexts(db)]


@router.post("/contexts", response_model=CreatedContextOut, status_code=status.HTTP_201_CREATED,
             summary="Create a context with its subjects and make it active (also completes onboarding); a school "
                     "class's official syllabus is copied into each picked subject")
async def create_context(body: ContextCreate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    picked = await service.validate_new_context(db, body)
    created = await repo.create_context(db, {
        "p_level_code": body.level_code,
        "p_title": body.title.strip(),
        "p_curriculum_id": str(body.curriculum_id) if body.curriculum_id else None,
        "p_custom_curriculum": body.custom_curriculum,
        "p_programme_id": str(body.programme_id) if body.programme_id else None,
        "p_department_id": str(body.department_id) if body.department_id else None,
        "p_stream": body.stream,
        "p_term": body.term,
        "p_institution": body.institution,
        "p_catalog_subject_ids": [str(s) for s in body.catalog_subject_ids],
        "p_custom_subjects": body.custom_subjects,
    })
    # the student's own regulation first (they know which one they were admitted under), else the catalog's
    regulation = (body.regulation or "").strip() or await service.regulation_of(db, picked)
    if regulation:  # e.g. JNTUH R25: shown with the workspace, so the student sees which syllabus it follows
        await repo.update_context(db, UUID(created["id"]), {"regulation": regulation})
    # classes 1 to 6: each picked subject gets its class's official syllabus; a subject without one is reported, so
    # the student is told and can upload it
    copies = await official.copy_for_context(db, UUID(created["id"]), body.term) if picked else []
    return {**service.shape_context(await _context_or_404(db, UUID(created["id"]))), "official": copies}


@router.get("/contexts/active", response_model=ContextOut | None, summary="The active context (null before onboarding)")
async def get_active(_: CurrentUser, db: UserDB) -> dict[str, Any] | None:
    row = await repo.get_active_context(db)
    return service.shape_context(row) if row else None


@router.patch("/contexts/{context_id}", response_model=ContextOut)
async def update_context(context_id: UUID, body: ContextUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    await _context_or_404(db, context_id)
    values = body.model_dump(exclude_none=True)
    if values:
        await repo.update_context(db, context_id, values)
    return service.shape_context(await _context_or_404(db, context_id))


@router.post("/contexts/{context_id}/activate", response_model=ContextOut,
             summary="Switch the active workspace (previous context keeps all its history)")
async def activate(context_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context_or_404(db, context_id)
    if ctx.get("archived_at"):
        raise AppError("CONTEXT_ARCHIVED", "Restore this context before activating it.", status.HTTP_409_CONFLICT)
    await repo.activate_context(db, context_id)
    return service.shape_context(await _context_or_404(db, context_id))


@router.post("/contexts/{context_id}/archive", response_model=ContextOut,
             summary="Archive an inactive context (read-only history; nothing is deleted)")
async def archive(context_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context_or_404(db, context_id)
    if ctx["is_active"]:
        raise AppError("CONTEXT_ACTIVE", "Switch to another context before archiving this one.",
                       status.HTTP_409_CONFLICT)
    await repo.update_context(db, context_id, {"archived_at": datetime.now(UTC).isoformat()})
    await events_repo.log_event(db, context_id=context_id, event_type="context.archived",
                                entity_type="academic_context", entity_id=context_id, payload={"title": ctx["title"]})
    return service.shape_context(await _context_or_404(db, context_id))


@router.post("/contexts/{context_id}/restore", response_model=ContextOut)
async def restore(context_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _context_or_404(db, context_id)
    await repo.update_context(db, context_id, {"archived_at": None})
    if ctx.get("archived_at"):
        await events_repo.log_event(db, context_id=context_id, event_type="context.restored",
                                    entity_type="academic_context", entity_id=context_id,
                                    payload={"title": ctx["title"]})
    return service.shape_context(await _context_or_404(db, context_id))


@router.get("/contexts/{context_id}/subjects", summary="Subjects of one context")
async def context_subjects(context_id: UUID, _: CurrentUser, db: UserDB) -> list[dict[str, Any]]:
    await _context_or_404(db, context_id)
    return await repo.list_subjects(db, context_id)


# ----------------------------------------------------------------- preferences
@prefs_router.get("/preferences", response_model=PreferencesOut, summary="Learning preferences")
async def get_preferences(user: CurrentUser, db: UserDB) -> dict[str, Any]:
    return await repo.get_preferences(db, user.id)


@prefs_router.put("/preferences", response_model=PreferencesOut,
                  summary="Update learning preferences (at most two of three may be disabled)")
async def put_preferences(body: Preferences, user: CurrentUser, db: UserDB) -> dict[str, Any]:
    return await repo.update_preferences(db, user.id, body.model_dump())
