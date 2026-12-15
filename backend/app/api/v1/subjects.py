"""Subjects hub: subject workspaces, versioned syllabus per subject, topic progress."""

from __future__ import annotations

import asyncio
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import CurrentUser, UserDB
from app.core.errors import AppError
from app.repositories import academics as academics_repo
from app.repositories import curriculum as repo
from app.repositories import events as events_repo
from app.repositories import materials as materials_repo
from app.services import curriculum as service
from app.services import knowledge
from app.worker import queue

router = APIRouter()


# ----------------------------------------------------------------- schemas
class SubjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=160)
    code: str | None = Field(default=None, max_length=40)
    description: str | None = Field(default=None, max_length=2000)
    credits: float | None = Field(default=None, ge=0, le=40)


class SubjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=160)
    code: str | None = Field(default=None, max_length=40)
    description: str | None = Field(default=None, max_length=2000)
    credits: float | None = Field(default=None, ge=0, le=40)
    color: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")


class TopicIn(BaseModel):
    # official titles are kept whole (a numbered Social Science paragraph can pass 400 characters): up to 1000
    title: str = Field(min_length=1, max_length=1000)
    subtopics: list[str] = Field(default_factory=list, max_length=40)

    @field_validator("subtopics")
    @classmethod
    def _clean(cls, v: list[str]) -> list[str]:
        return [s.strip()[:1000] for s in v if s.strip()]


class UnitIn(BaseModel):
    number: int | None = Field(default=None, ge=1, le=50)
    title: str = Field(min_length=1, max_length=1000)  # a unit titled with all the competencies of its row
    hours: int | None = Field(default=None, ge=0, le=200)
    topics: list[TopicIn] = Field(default_factory=list, max_length=80)
    tools: list[str] = Field(default_factory=list, max_length=30)

    @field_validator("tools")
    @classmethod
    def _tools(cls, v: list[str]) -> list[str]:
        return [s.strip()[:120] for s in v if s.strip()]


class OutcomeIn(BaseModel):
    code: str | None = Field(default=None, max_length=20)
    description: str = Field(min_length=1, max_length=1000)
    level: str | None = Field(default=None, max_length=10)


class ResourceIn(BaseModel):
    kind: Literal["textbook", "reference", "web", "tool"]
    text: str = Field(min_length=1, max_length=1000)
    url: str | None = Field(default=None, max_length=1000, pattern=r"^https?://")


class SyllabusIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    regulation: str | None = Field(default=None, max_length=60)
    course_code: str | None = Field(default=None, max_length=40)
    course_title: str | None = Field(default=None, max_length=200)
    source: Literal["manual", "import", "import_ai"] = "manual"
    source_filename: str | None = Field(default=None, max_length=255)
    source_text: str | None = Field(default=None, max_length=200_000)
    activate: bool = True
    units: list[UnitIn] = Field(min_length=1, max_length=50)
    # an official syllabus copied in can carry many learning outcomes (Environmental Science, class 2: 78)
    outcomes: list[OutcomeIn] = Field(default_factory=list, max_length=120)
    objectives: list[str] = Field(default_factory=list, max_length=60)
    practicals: list[str] = Field(default_factory=list, max_length=60)
    resources: list[ResourceIn] = Field(default_factory=list, max_length=120)
    lecture: int | None = Field(default=None, ge=0, le=12)
    tutorial: int | None = Field(default=None, ge=0, le=12)
    practical: int | None = Field(default=None, ge=0, le=20)
    credits: float | None = Field(default=None, ge=0, le=20)
    theory_hours: int | None = Field(default=None, ge=0, le=400)
    practical_hours: int | None = Field(default=None, ge=0, le=400)

    @field_validator("objectives", "practicals")
    @classmethod
    def _items(cls, v: list[str]) -> list[str]:
        return [s.strip()[:1000] for s in v if s.strip()]


class ProgressIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["not_started", "in_progress", "completed"]


# ----------------------------------------------------------------- helpers
async def _active_context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Create an academic context first.", status.HTTP_409_CONFLICT)
    return ctx


async def _subject_or_404(db: UserDB, subject_id: UUID) -> dict[str, Any]:
    subject = await repo.get_subject(db, subject_id)
    if subject is None:
        raise AppError("NOT_FOUND", "Subject not found.", status.HTTP_404_NOT_FOUND)
    return subject


async def subject_detail(db: UserDB, subject: dict[str, Any], version_id: UUID | None = None,
                         versions: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    versions = versions if versions is not None else await repo.versions(db, UUID(subject["id"]))
    chosen = (
        next((v for v in versions if version_id and v["id"] == str(version_id)), None)
        if version_id
        else next((v for v in versions if v["is_active"]), None)
    )
    if version_id and chosen is None:
        raise AppError("NOT_FOUND", "Syllabus version not found.", status.HTTP_404_NOT_FOUND)
    syllabus = None
    if chosen:
        (units, topics, outcomes), items = await asyncio.gather(
            repo.version_parts(db, UUID(chosen["id"])), repo.version_items(db, UUID(chosen["id"]))
        )
        syllabus = {"version": chosen, **service.build_tree(units, topics, outcomes, items)}
    return {"subject": subject, "syllabus": syllabus, "versions": versions}


# ----------------------------------------------------------------- subjects
@router.get("/subjects", summary="Subjects of the active context with syllabus coverage")
async def list_subjects(_: CurrentUser, db: UserDB, include_archived: bool = False) -> dict[str, Any]:
    ctx = await _active_context(db)
    subjects, overview_rows = await asyncio.gather(
        repo.list_subjects(db, UUID(ctx["id"]), include_archived=include_archived), repo.overview(db, UUID(ctx["id"]))
    )
    overview = {o["subject_id"]: o for o in overview_rows}
    return {
        "context_id": ctx["id"],
        "regulation": ctx.get("regulation"),
        "subjects": [{**s, "syllabus": overview.get(s["id"])} for s in subjects],
    }


@router.post("/subjects", status_code=status.HTTP_201_CREATED, summary="Add a subject to the active context")
async def create_subject(body: SubjectCreate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _active_context(db)
    subject = await repo.create_subject(db, UUID(ctx["id"]), body.model_dump(exclude_none=True))
    await events_repo.log_event(
        db,
        context_id=ctx["id"],
        subject_id=subject["id"],
        event_type="subject.created",
        entity_type="subject",
        entity_id=subject["id"],
        payload={"subject": subject["name"]},
    )
    await service.refresh_context_profile(db, UUID(ctx["id"]))
    return subject


@router.get("/subjects/{subject_id}", summary="Subject workspace: details, active syllabus tree, versions")
async def get_subject(subject_id: UUID, _: CurrentUser, db: UserDB, version_id: UUID | None = None) -> dict[str, Any]:
    subject, versions = await asyncio.gather(_subject_or_404(db, subject_id), repo.versions(db, subject_id))
    return await subject_detail(db, subject, version_id, versions)


@router.patch("/subjects/{subject_id}")
async def update_subject(subject_id: UUID, body: SubjectUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    subject = await _subject_or_404(db, subject_id)
    values = body.model_dump(exclude_unset=True)
    if values:
        subject = await repo.update_subject(db, subject_id, values) or subject
        if "name" in values:
            await service.refresh_context_profile(db, UUID(subject["context_id"]))
    return subject


@router.post("/subjects/{subject_id}/archive")
async def archive_subject(subject_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    subject = await _subject_or_404(db, subject_id)
    updated = await repo.archive_subject(db, subject_id, True) or subject
    await events_repo.log_event(
        db,
        context_id=subject["context_id"],
        subject_id=subject_id,
        event_type="subject.archived",
        entity_type="subject",
        entity_id=subject_id,
        payload={"subject": subject["name"]},
    )
    await service.refresh_context_profile(db, UUID(subject["context_id"]))
    return updated


@router.post("/subjects/{subject_id}/restore")
async def restore_subject(subject_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    subject = await _subject_or_404(db, subject_id)
    updated = await repo.archive_subject(db, subject_id, False) or subject
    await service.refresh_context_profile(db, UUID(subject["context_id"]))
    return updated


# ----------------------------------------------------------------- syllabus
RECHECK_LIMIT = 200


async def recheck_materials(db: UserDB, context_id: str) -> int:
    """After a syllabus changes, every file of the workspace is judged again in the background (10R): does it still
    fit the subjects, and which of the (new) topics does it teach? Confirmed links are never moved; new suggestions
    wait for the student, and a file that no longer fits gets a notification instead of being removed."""
    rows = await db.select("materials", {"select": "id", "context_id": f"eq.{context_id}", "deleted_at": "is.null",
                                         "limit": str(RECHECK_LIMIT)})
    for row in rows:
        await queue.enqueue(db, "check_relevance", {"material_id": row["id"]}, dedupe=f"rel:{row['id']}", priority=40)
    return len(rows)


@router.post(
    "/subjects/{subject_id}/syllabus",
    status_code=status.HTTP_201_CREATED,
    summary="Save a new syllabus version (verified structure from import or manual editing)",
)
async def save_syllabus(subject_id: UUID, body: SyllabusIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    subject = await _subject_or_404(db, subject_id)
    if subject.get("archived_at"):
        raise AppError(
            "SUBJECT_ARCHIVED", "Restore the subject before changing its syllabus.", status.HTTP_409_CONFLICT
        )
    if not any(u.topics for u in body.units):
        raise AppError("EMPTY_SYLLABUS", "Add at least one topic before saving.", status.HTTP_422_UNPROCESSABLE_CONTENT)
    await repo.save_version(db, subject_id, body.model_dump())
    await service.refresh_context_profile(db, UUID(subject["context_id"]))
    await recheck_materials(db, subject["context_id"])
    return await subject_detail(db, await _subject_or_404(db, subject_id))


@router.post("/syllabus/versions/{version_id}/activate", summary="Make an earlier syllabus version current")
async def activate_version(version_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    version = await repo.get_version(db, version_id)
    if version is None:
        raise AppError("NOT_FOUND", "Syllabus version not found.", status.HTTP_404_NOT_FOUND)
    await repo.activate_version(db, version_id)
    subject = await _subject_or_404(db, UUID(version["subject_id"]))
    await service.refresh_context_profile(db, UUID(subject["context_id"]))
    await recheck_materials(db, subject["context_id"])
    return await subject_detail(db, subject)


@router.put(
    "/syllabus/topics/{topic_id}/progress", summary="Mark a syllabus topic not started / in progress / completed"
)
async def set_progress(topic_id: UUID, body: ProgressIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    topic = await repo.get_topic(db, topic_id)
    if topic is None:
        raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
    version = topic.get("syllabus_versions") or {}
    if not version.get("is_active"):
        raise AppError(
            "VERSION_INACTIVE", "Progress is tracked on the current syllabus version only.", status.HTTP_409_CONFLICT
        )
    row = await repo.set_topic_progress(db, topic_id, body.status)
    subject = await _subject_or_404(db, UUID(version["subject_id"]))
    if body.status != "not_started":
        await events_repo.log_event(
            db,
            context_id=subject["context_id"],
            subject_id=subject["id"],
            event_type="topic.completed" if body.status == "completed" else "topic.started",
            entity_type="syllabus_topic",
            entity_id=topic_id,
            payload={"topic": topic["title"], "subject": subject["name"]},
        )
    return row


# ----------------------------------------------------------------- coverage & compare
@router.get("/subjects/{subject_id}/coverage",
            summary="Coverage analysis: which current-syllabus topics have verified materials (and which are missing)")
async def coverage(subject_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    await _subject_or_404(db, subject_id)
    topics = await materials_repo.coverage(db, subject_id)
    active = next((v for v in await repo.versions(db, subject_id) if v["is_active"]), None)
    by_topic: dict[str, list[dict[str, Any]]] = {}
    if active:
        for m in await materials_repo.topic_mappings_for_subject(db, active["id"]):
            material = m.get("materials") or {}
            if material.get("deleted_at"):
                continue
            by_topic.setdefault(m["topic_id"], []).append({
                "mapping_id": m["id"], "material_id": material.get("id"), "title": material.get("title"),
                "kind": material.get("kind"), "status": m["status"], "location_kind": m["location_kind"],
                "location_from": m.get("location_from"), "location_to": m.get("location_to")})
    items = [{**t, "materials": by_topic.get(t["topic_id"], [])} for t in topics]
    covered = sum(1 for t in items if t["verified"] > 0)
    return {"version_id": active["id"] if active else None, "topics": items,
            "summary": {"topics": len(items), "covered": covered, "missing": len(items) - covered,
                        "pending_review": sum(1 for t in items if t["pending"] > 0)}}


@router.get(
    "/syllabus/topics/{topic_id}/knowledge",
    summary="Topic knowledge view: materials, related outcomes and labs (with reasons), tools, books, sequence",
)
async def topic_knowledge(topic_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    topic = await repo.get_topic(db, topic_id)
    if topic is None:
        raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
    version_id = UUID(topic["version_id"])
    subject_id = (topic.get("syllabus_versions") or {}).get("subject_id")
    # everything below depends only on the topic, so it is fetched in parallel (one round trip instead of six)
    version, subject, (units, topics, outcomes), items, mappings = await asyncio.gather(
        repo.get_version(db, version_id),
        _subject_or_404(db, UUID(subject_id)) if subject_id else asyncio.sleep(0, result=None),
        repo.version_parts(db, version_id),
        repo.version_items(db, version_id),
        materials_repo.mappings_for_topic(db, topic_id),
    )
    if subject is None:
        subject = await _subject_or_404(db, UUID(version["subject_id"]))
    return knowledge.topic_knowledge(
        topic_id=str(topic_id), subject=subject, version=version, units=units, topics=topics, outcomes=outcomes,
        items=items, mappings=mappings,
    )


@router.get("/subjects/{subject_id}/syllabus/compare", summary="Compare two syllabus versions of a subject")
async def compare(subject_id: UUID, base: UUID, target: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    subject = await _subject_or_404(db, subject_id)
    trees = []
    for vid in (base, target):
        detail = await subject_detail(db, subject, vid)
        trees.append(detail["syllabus"])
    return {"base": trees[0]["version"], "target": trees[1]["version"], **service.compare_versions(trees[0], trees[1])}
