"""Materials hub: private library, versions, previews, trash, and manual many-to-many topic mapping."""

from __future__ import annotations

import asyncio
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, File, Form, Query, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.api.deps import CurrentUser, UserDB, UserStorage
from app.api.limits import ai_route, limited
from app.core.errors import AppError
from app.documents import convert
from app.materials.files import MAX_MATERIAL_BYTES, MaterialRejected, default_title, inspect_upload, safe_filename
from app.repositories import academics as academics_repo
from app.repositories import curriculum as curriculum_repo
from app.repositories import events as events_repo
from app.repositories import materials as repo
from app.worker import queue

router = APIRouter(prefix="/materials")


# ----------------------------------------------------------------------------- shaping
def mapping_status_summary(rows: list[dict[str, Any]]) -> dict[str, int]:
    counts = {"verified": 0, "suggested": 0, "needs_review": 0, "rejected": 0}
    for r in rows or []:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    return counts


def shape_material(row: dict[str, Any]) -> dict[str, Any]:
    subject = row.get("subjects") if isinstance(row.get("subjects"), dict) else None
    mappings = mapping_status_summary(row.get("material_topic_mappings") or [])
    return {
        "id": row["id"],
        "title": row["title"],
        "description": row.get("description"),
        "kind": row["kind"],
        "status": row["status"],
        "relevance_status": row.get("relevance_status"),
        "relevance_reason": row.get("relevance_reason"),
        "relevance_score": row.get("relevance_score"),
        "link_mode": row.get("link_mode", "suggest"),
        "language": row.get("language"),
        "subject_id": row.get("subject_id"),
        "subject_name": subject.get("name") if subject else None,
        "current_version": row.get("current"),
        "deleted_at": row.get("deleted_at"),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "mappings": mappings,
        "mapped": (mappings["verified"] + mappings["suggested"] + mappings["needs_review"]) > 0,
    }


def shape_mapping(row: dict[str, Any]) -> dict[str, Any]:
    topic = row.get("syllabus_topics") or {}
    unit = topic.get("syllabus_units") or {}
    version = row.get("syllabus_versions") or {}
    subject = version.get("subjects") or {}
    return {
        "id": row["id"],
        "material_id": row["material_id"],
        "topic_id": row["topic_id"],
        "topic_title": topic.get("title"),
        "unit_number": unit.get("number"),
        "unit_title": unit.get("title"),
        "subject_id": version.get("subject_id"),
        "subject_name": subject.get("name"),
        "syllabus_version_id": row["syllabus_version_id"],
        "syllabus_version_no": version.get("version_no"),
        "material_version_id": row.get("material_version_id"),
        "location_kind": row["location_kind"],
        "location_from": row.get("location_from"),
        "location_to": row.get("location_to"),
        "method": row["method"],
        "confidence": row.get("confidence"),
        "status": row["status"],
        "note": row.get("note"),
        "verified_at": row.get("verified_at"),
        "updated_at": row["updated_at"],
        "reason": row.get("reason"),
        "strength": row.get("strength"),
        "evidence": row.get("evidence") or [],
    }


async def _active_context(db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Create an academic context first.", status.HTTP_409_CONFLICT)
    return ctx


async def enqueue_processing(db: UserDB, material_id: str, version_id: str, kind: str) -> None:
    """Background work for a new version (10R durable jobs): read its text (topic links, articles and the AI cite it)
    and, for Office files, make the exact-view PDF. Legacy .ppt/.doc can only be read from that PDF."""
    target = {"material_id": material_id, "version_id": version_id}
    if kind in convert.KINDS:
        await queue.enqueue(db, "render_original", target, dedupe=f"render:{version_id}", priority=12)
    if kind not in ("ppt", "doc"):
        await queue.enqueue(db, "read_document", target, dedupe=f"read:{version_id}")


async def retag_later(db: UserDB, material_id: str) -> None:
    """Links changed: the material's search passages learn their (new) topics in the background (11R)."""
    from app.vectors.index import request_retag

    await request_retag(db, material_id)


async def _material_or_404(db: UserDB, material_id: UUID) -> dict[str, Any]:
    row = await repo.get_material(db, material_id)
    if row is None:
        raise AppError("NOT_FOUND", "Material not found.", status.HTTP_404_NOT_FOUND)
    return row


async def _read_upload(file: UploadFile) -> tuple[bytes, Any]:
    data = await file.read(MAX_MATERIAL_BYTES + 1)
    try:
        return data, inspect_upload(data, file.filename or "upload")
    except MaterialRejected as exc:
        raise AppError("FILE_REJECTED", str(exc), status.HTTP_422_UNPROCESSABLE_CONTENT) from exc


async def _check_duplicate(db: UserDB, sha256: str, context_id: str) -> None:
    for hit in await repo.find_by_hash(db, sha256):
        m = hit.get("materials") or {}
        if m.get("context_id") == context_id:
            where = "in Trash" if m.get("deleted_at") else "in your library"
            raise AppError(
                "DUPLICATE_FILE",
                f"This exact file is already {where} as “{m.get('title')}”.",
                status.HTTP_409_CONFLICT,
                details={"material_id": m.get("id"), "in_trash": bool(m.get("deleted_at"))},
            )


async def _validate_subject(db: UserDB, subject_id: UUID | None, context_id: str) -> None:
    if subject_id is None:
        return
    subject = await curriculum_repo.get_subject(db, subject_id)
    if subject is None or subject["context_id"] != context_id:
        raise AppError(
            "INVALID_SUBJECT",
            "Choose a subject from your current academic context.",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )


# ----------------------------------------------------------------------------- library
@router.get("", summary="Library of the active context (all, by subject, unmapped, trash, search)")
async def list_materials(
    _: CurrentUser,
    db: UserDB,
    view: Literal["all", "unmapped", "trash", "no_subject"] = "all",
    subject_id: UUID | None = None,
    q: str | None = Query(default=None, max_length=80),
) -> dict[str, Any]:
    ctx = await _active_context(db)
    found, summary = await asyncio.gather(  # independent: fetched at the same time
        repo.list_materials(db, UUID(ctx["id"]), trash=view == "trash", subject_id=subject_id, query=q),
        repo.overview(db, UUID(ctx["id"])),
    )
    rows = [shape_material(r) for r in found]
    if view == "unmapped":
        rows = [r for r in rows if not r["mapped"]]
    elif view == "no_subject":
        rows = [r for r in rows if r["subject_id"] is None]
    return {"items": rows, "overview": summary}


@router.get("/overview", summary="Per-subject counts, unmapped and review totals")
async def overview(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await _active_context(db)
    return await repo.overview(db, UUID(ctx["id"]))


@router.post(
    "", status_code=status.HTTP_201_CREATED, dependencies=[limited("upload", 60)],
    summary="Upload a material (validated by content, private storage)"
)
async def upload_material(
    user: CurrentUser,
    db: UserDB,
    storage: UserStorage,
    background: BackgroundTasks,
    file: Annotated[UploadFile, File()],
    title: Annotated[str | None, Form(max_length=200)] = None,
    subject_id: Annotated[UUID | None, Form()] = None,
) -> dict[str, Any]:
    ctx = await _active_context(db)
    data, info = await _read_upload(file)
    await _validate_subject(db, subject_id, ctx["id"])
    await _check_duplicate(db, info.sha256, ctx["id"])

    material = await repo.create_material(
        db,
        {
            "context_id": ctx["id"],
            "subject_id": str(subject_id) if subject_id else None,
            "title": (title or "").strip() or default_title(file.filename or "material"),
            "kind": info.kind,
            "status": "needs_conversion" if info.needs_conversion else "uploaded",
        },
    )
    path = f"{user.id}/{ctx['id']}/{material['id']}/v1/{safe_filename(file.filename or 'material', info.extension)}"
    try:
        await storage.upload(path, data, info.mime)
        version = await repo.create_version(
            db,
            {
                "material_id": material["id"],
                "version_no": 1,
                "storage_path": path,
                "original_filename": (file.filename or "material")[:255],
                "mime": info.mime,
                "size_bytes": info.size,
                "sha256": info.sha256,
                "page_count": info.page_count,
            },
        )
    except Exception:
        await repo.delete_material_row(db, UUID(material["id"]))  # no orphan rows if storage/versions fail
        raise
    await repo.update_material(db, UUID(material["id"]), {"current_version_id": version["id"]})
    await events_repo.log_event(
        db,
        context_id=ctx["id"],
        subject_id=subject_id,
        event_type="material.uploaded",
        entity_type="material",
        entity_id=material["id"],
        payload={"title": material["title"], "kind": info.kind, "pages": info.page_count},
    )
    # Read the text of every page/slide right away (topic articles and the topic Q&A cite it).
    # 10R: reading is a durable job (survives restarts, retries, shows its stages in "Processing")
    await enqueue_processing(db, material["id"], version["id"], info.kind)
    return await material_detail(db, UUID(material["id"]))


async def material_detail(db: UserDB, material_id: UUID) -> dict[str, Any]:
    # one round trip instead of four (RLS hides another student's rows, so nothing leaks before the 404)
    row, versions, mappings, history = await asyncio.gather(
        _material_or_404(db, material_id), repo.versions(db, material_id), repo.mappings(db, material_id),
        repo.history(db, material_id),
    )
    return {
        "material": shape_material(row),
        "versions": versions,
        "mappings": [shape_mapping(m) for m in mappings],
        "history": history,
    }


@router.get("/review", summary="Mappings waiting for the student's decision (suggested / needs review)")
async def review_queue(_: CurrentUser, db: UserDB) -> list[dict[str, Any]]:
    ctx = await _active_context(db)
    out = []
    for row in await repo.review_queue(db):
        m = row.get("materials") or {}
        if m.get("context_id") == ctx["id"] and not m.get("deleted_at"):
            out.append({**shape_mapping(row), "material_title": m.get("title")})
    return out


@router.get("/{material_id}", summary="Material details, versions, topic mappings and mapping history")
async def get_material(material_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    return await material_detail(db, material_id)


class MaterialUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    subject_id: UUID | None = None
    link_mode: Literal["suggest", "manual"] | None = None  # how the student wants this material linked to topics


@router.post("/{material_id}/links/suggest", dependencies=[ai_route("links", per_minute=10)],
             summary="Find the topics this material teaches (suggestions to confirm)")
async def suggest_links(material_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    from app.linking.suggest import suggest

    await _material_or_404(db, material_id)
    summary = await suggest(db, material_id)
    await retag_later(db, str(material_id))
    return {**await material_detail(db, material_id), "suggestion": summary}


@router.patch("/{material_id}")
async def update_material(material_id: UUID, body: MaterialUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _material_or_404(db, material_id)
    values = body.model_dump(exclude_unset=True)
    if "subject_id" in values:
        await _validate_subject(db, body.subject_id, row["context_id"])
        values["subject_id"] = str(body.subject_id) if body.subject_id else None
    if values:
        await repo.update_material(db, material_id, values)
    if "subject_id" in values and values["subject_id"] != row.get("subject_id"):
        # Mappings to another subject's topics are flagged, never silently kept as verified.
        for mapping in await repo.mappings(db, material_id):
            shaped = shape_mapping(mapping)
            if shaped["subject_id"] != values["subject_id"] and shaped["status"] == "verified":
                await repo.update_mapping(
                    db,
                    UUID(shaped["id"]),
                    {"status": "needs_review", "note": "Moved to another subject. Check this topic."},
                )
                await repo.record_history(
                    db,
                    material_id=material_id,
                    mapping_id=shaped["id"],
                    topic_id=shaped["topic_id"],
                    action="updated",
                    before={"status": "verified"},
                    after={"status": "needs_review"},
                )
        await retag_later(db, str(material_id))  # confirmed links became "needs review": passages follow
    return await material_detail(db, material_id)


@router.post(
    "/{material_id}/versions", status_code=status.HTTP_201_CREATED, summary="Upload a newer version of a material"
)
async def add_version(
    material_id: UUID,
    user: CurrentUser,
    db: UserDB,
    storage: UserStorage,
    background: BackgroundTasks,
    file: Annotated[UploadFile, File()],
) -> dict[str, Any]:
    row = await _material_or_404(db, material_id)
    if row.get("deleted_at"):
        raise AppError("IN_TRASH", "Restore the material before adding a version.", status.HTTP_409_CONFLICT)
    data, info = await _read_upload(file)
    if info.kind != row["kind"]:
        raise AppError(
            "KIND_MISMATCH",
            f"A new version must be the same type ({row['kind']}).",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    existing = await repo.versions(db, material_id)
    if any(v["sha256"] == info.sha256 for v in existing):
        raise AppError(
            "DUPLICATE_FILE", "This exact file is already a version of this material.", status.HTTP_409_CONFLICT
        )
    number = max(v["version_no"] for v in existing) + 1 if existing else 1
    path = f"{user.id}/{row['context_id']}/{material_id}/v{number}/{safe_filename(file.filename or 'material', info.extension)}"  # noqa: E501
    await storage.upload(path, data, info.mime)
    version = await repo.create_version(
        db,
        {
            "material_id": str(material_id),
            "version_no": number,
            "storage_path": path,
            "original_filename": (file.filename or "material")[:255],
            "mime": info.mime,
            "size_bytes": info.size,
            "sha256": info.sha256,
            "page_count": info.page_count,
        },
    )
    await repo.update_material(
        db,
        material_id,
        {"current_version_id": version["id"], "status": "needs_conversion" if info.needs_conversion else "uploaded"},
    )
    await enqueue_processing(db, str(material_id), version["id"], info.kind)
    # Version-aware mapping: page ranges may have moved, so verified mappings go back for review.
    flagged = await repo.update_mappings_for_material(
        db,
        material_id,
        {"status": "needs_review", "note": f"Version {number} uploaded. Check the pages."},
        extra={"status": "eq.verified"},
    )
    for m in flagged:
        await repo.record_history(
            db,
            material_id=material_id,
            mapping_id=m["id"],
            topic_id=m["topic_id"],
            action="updated",
            before={"status": "verified"},
            after={"status": "needs_review", "version": number},
        )
    await events_repo.log_event(
        db,
        context_id=row["context_id"],
        subject_id=row.get("subject_id"),
        event_type="material.version_added",
        entity_type="material",
        entity_id=material_id,
        payload={"title": row["title"], "version": number},
    )
    return await material_detail(db, material_id)


@router.get("/{material_id}/file", summary="Short-lived private link to open a material (records where you are)")
async def open_file(
    material_id: UUID,
    _: CurrentUser,
    db: UserDB,
    storage: UserStorage,
    version_id: UUID | None = None,
    page: int | None = Query(default=None, ge=1, le=10000),
    record: bool = Query(default=True, description="false: only check (e.g. is the exact view ready?)"),
) -> dict[str, Any]:
    row = await _material_or_404(db, material_id)
    versions = await repo.versions(db, material_id)
    target = (
        next((v for v in versions if version_id and v["id"] == str(version_id)), None)
        if version_id
        else next((v for v in versions if v["id"] == row.get("current_version_id")), versions[0] if versions else None)
    )
    if target is None:
        raise AppError("NOT_FOUND", "File version not found.", status.HTTP_404_NOT_FOUND)
    url = await storage.signed_url(target["storage_path"], expires_in=300)
    rendition = None
    if row["kind"] in convert.KINDS:  # the exact view (PDF made by PowerPoint/Word or LibreOffice)
        rendition = {"status": target.get("rendition_status") or "missing", "engine": target.get("rendition_engine"),
                     "url": await storage.signed_url(target["rendition_path"], expires_in=300)
                     if target.get("rendition_status") == "ready" and target.get("rendition_path") else None,
                     "available": convert.engine_for(row["kind"]) is not None,
                     "slides": target.get("rendition_images") or 0}
    if record and not row.get("deleted_at"):
        await events_repo.log_event(
            db,
            context_id=row["context_id"],
            subject_id=row.get("subject_id"),
            event_type="material.opened",
            entity_type="material",
            entity_id=material_id,
            payload={"title": row["title"], "page": page, "version": target["version_no"]},
        )
    return {"url": url, "expires_in": 300, "mime": target["mime"], "page": page, "version_no": target["version_no"],
            "rendition": rendition}


@router.get("/{material_id}/slides", summary="Short-lived links to every slide picture of the exact view")
async def slide_links(material_id: UUID, _: CurrentUser, db: UserDB, storage: UserStorage) -> dict[str, Any]:
    row = await _material_or_404(db, material_id)
    versions = await repo.versions(db, material_id)
    current = next((v for v in versions if v["id"] == row.get("current_version_id")), None)
    count = (current or {}).get("rendition_images") or 0
    if not current or current.get("rendition_status") != "ready" or not count:
        return {"count": 0, "urls": []}
    urls = await storage.signed_urls([convert.slide_path(current["rendition_path"], n) for n in range(1, count + 1)],
                                     expires_in=900)
    return {"count": count, "urls": urls, "expires_in": 900}


@router.post("/{material_id}/render", status_code=status.HTTP_202_ACCEPTED,
             summary="Make the exact view (PDF) of a PowerPoint/Word file in the background")
async def render_original(material_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _material_or_404(db, material_id)
    if row["kind"] not in convert.KINDS or not row.get("current_version_id"):
        raise AppError("NOT_OFFICE", "Only PowerPoint and Word files need an exact view.",
                       status.HTTP_422_UNPROCESSABLE_CONTENT)
    if convert.engine_for(row["kind"]) is None:
        return {"status": "unavailable"}
    job = await queue.enqueue(db, "render_original", {"material_id": str(material_id),
                                                      "version_id": row["current_version_id"]},
                              dedupe=f"render:{row['current_version_id']}", priority=8)
    return {"status": "queued" if job else "already_queued"}


@router.delete("/{material_id}", summary="Move to Trash (restorable)")
async def trash_material(material_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _material_or_404(db, material_id)
    await repo.update_material(db, material_id, {"deleted_at": repo.now()})
    await events_repo.log_event(
        db,
        context_id=row["context_id"],
        subject_id=row.get("subject_id"),
        event_type="material.deleted",
        entity_type="material",
        entity_id=material_id,
        payload={"title": row["title"]},
    )
    return await material_detail(db, material_id)


@router.post("/{material_id}/restore", summary="Restore from Trash")
async def restore_material(material_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    row = await _material_or_404(db, material_id)
    await repo.update_material(db, material_id, {"deleted_at": None})
    await events_repo.log_event(
        db,
        context_id=row["context_id"],
        subject_id=row.get("subject_id"),
        event_type="material.restored",
        entity_type="material",
        entity_id=material_id,
        payload={"title": row["title"]},
    )
    return await material_detail(db, material_id)


@router.delete(
    "/{material_id}/permanent",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete permanently (only from Trash): removes every stored file and all mappings",
)
async def delete_permanently(
    material_id: UUID,
    _: CurrentUser,
    db: UserDB,
    storage: UserStorage,
    confirm: str = Query(..., description="Must be DELETE"),
) -> None:
    row = await _material_or_404(db, material_id)
    if not row.get("deleted_at"):
        raise AppError("NOT_IN_TRASH", "Move the material to Trash first.", status.HTTP_409_CONFLICT)
    if confirm != "DELETE":
        raise AppError(
            "CONFIRMATION_REQUIRED", "Type DELETE to confirm permanent deletion.", status.HTTP_422_UNPROCESSABLE_CONTENT
        )
    versions = await repo.versions(db, material_id)
    paths = [v["storage_path"] for v in versions] + [v["rendition_path"] for v in versions if v.get("rendition_path")]
    paths += [convert.slide_path(v["rendition_path"], n) for v in versions if v.get("rendition_path")
              for n in range(1, (v.get("rendition_images") or 0) + 1)]
    await storage.remove(paths)
    await repo.delete_material_row(db, material_id)


# ----------------------------------------------------------------------------- topic mapping
class MappingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_id: UUID
    location_kind: Literal["page", "slide", "whole"] = "page"
    location_from: int | None = Field(default=None, ge=1, le=10000)
    location_to: int | None = Field(default=None, ge=1, le=10000)
    note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _range(self) -> MappingIn:
        if self.location_kind == "whole":
            self.location_from = self.location_to = None
        elif self.location_from and self.location_to and self.location_to < self.location_from:
            raise ValueError("the range must end after it starts")
        return self


class MappingUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["verified", "rejected"] | None = None
    location_kind: Literal["page", "slide", "whole"] | None = None
    location_from: int | None = Field(default=None, ge=1, le=10000)
    location_to: int | None = Field(default=None, ge=1, le=10000)
    note: str | None = Field(default=None, max_length=500)


def _check_range(material: dict[str, Any], start: int | None, end: int | None) -> None:
    pages = (material.get("current") or {}).get("page_count")
    if pages and any(p and p > pages for p in (start, end)):
        raise AppError(
            "OUT_OF_RANGE", f"This material has {pages} pages/slides.", status.HTTP_422_UNPROCESSABLE_CONTENT
        )


@router.post(
    "/{material_id}/mappings",
    status_code=status.HTTP_201_CREATED,
    summary="Map this material to a syllabus topic (manual = your verified decision)",
)
async def add_mapping(material_id: UUID, body: MappingIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    material = await _material_or_404(db, material_id)
    topic = await curriculum_repo.get_topic(db, body.topic_id)
    if topic is None:
        raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
    version = topic.get("syllabus_versions") or {}
    if not version.get("is_active"):
        raise AppError("VERSION_INACTIVE", "Map materials to the current syllabus version.", status.HTTP_409_CONFLICT)
    subject = await curriculum_repo.get_subject(db, UUID(version["subject_id"]))
    if subject is None or subject["context_id"] != material["context_id"]:
        raise AppError(
            "WRONG_CONTEXT", "That topic belongs to another academic context.", status.HTTP_422_UNPROCESSABLE_CONTENT
        )
    _check_range(material, body.location_from, body.location_to)
    existing = [m for m in await repo.mappings(db, material_id) if m["topic_id"] == str(body.topic_id)]
    if existing:
        raise AppError(
            "ALREADY_MAPPED",
            "Already linked to that topic. Edit the existing link.",
            status.HTTP_409_CONFLICT,
        )
    row = await repo.create_mapping(
        db,
        {
            "material_id": str(material_id),
            "material_version_id": material.get("current_version_id"),
            "topic_id": str(body.topic_id),
            "syllabus_version_id": topic["version_id"],
            "location_kind": body.location_kind,
            "location_from": body.location_from,
            "location_to": body.location_to,
            "method": "manual",
            "status": "verified",
            "note": body.note,
            "verified_at": repo.now(),
        },
    )
    await repo.record_history(
        db,
        material_id=material_id,
        mapping_id=row["id"],
        topic_id=body.topic_id,
        action="created",
        after={"status": "verified", "from": body.location_from, "to": body.location_to},
    )
    warning = None
    if material.get("subject_id") and material["subject_id"] != subject["id"]:
        warning = f"This topic is from {subject['name']}, not this material's subject."
    await events_repo.log_event(
        db,
        context_id=material["context_id"],
        subject_id=subject["id"],
        event_type="material.mapped",
        entity_type="material",
        entity_id=material_id,
        payload={"title": material["title"], "topic": topic["title"], "subject": subject["name"]},
    )
    detail = await material_detail(db, material_id)
    await retag_later(db, str(material_id))
    return {**detail, "warning": warning}


@router.patch("/mappings/{mapping_id}", summary="Verify, reject or correct a mapping (keeps an audit trail)")
async def update_mapping(mapping_id: UUID, body: MappingUpdate, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    mapping = await repo.get_mapping(db, mapping_id)
    if mapping is None:
        raise AppError("NOT_FOUND", "Mapping not found.", status.HTTP_404_NOT_FOUND)
    material = await _material_or_404(db, UUID(mapping["material_id"]))
    values = body.model_dump(exclude_unset=True)
    if values.get("location_kind") == "whole":  # a whole-file link has no page range (passages: every page)
        values["location_from"] = None
        values["location_to"] = None
    location_changed = any(k in values for k in ("location_kind", "location_from", "location_to"))
    if location_changed:
        _check_range(
            material,
            values.get("location_from", mapping.get("location_from")),
            values.get("location_to", mapping.get("location_to")),
        )
        if mapping["method"] == "automatic":
            values["method"] = "corrected"
    if values.get("status") == "verified" or (location_changed and "status" not in values):
        values["status"] = "verified"
        values["verified_at"] = repo.now()
        values["material_version_id"] = material.get("current_version_id")
    before = {k: mapping.get(k) for k in ("status", "location_kind", "location_from", "location_to", "method")}
    await repo.update_mapping(db, mapping_id, values)
    action = (
        "rejected"
        if values.get("status") == "rejected"
        else "verified"
        if values.get("status") == "verified"
        else "updated"
    )
    await repo.record_history(
        db,
        material_id=mapping["material_id"],
        mapping_id=mapping_id,
        topic_id=mapping["topic_id"],
        action=action,
        before=before,
        after={k: v for k, v in values.items() if k != "verified_at"},
    )
    await retag_later(db, mapping["material_id"])
    return await material_detail(db, UUID(mapping["material_id"]))


@router.delete("/mappings/{mapping_id}", summary="Remove a mapping (recorded in history)")
async def remove_mapping(mapping_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    mapping = await repo.get_mapping(db, mapping_id)
    if mapping is None:
        raise AppError("NOT_FOUND", "Mapping not found.", status.HTTP_404_NOT_FOUND)
    await repo.record_history(
        db,
        material_id=mapping["material_id"],
        mapping_id=None,
        topic_id=mapping["topic_id"],
        action="removed",
        before={"status": mapping["status"], "from": mapping.get("location_from"), "to": mapping.get("location_to")},
    )
    await repo.delete_mapping(db, mapping_id)
    await retag_later(db, mapping["material_id"])
    return await material_detail(db, UUID(mapping["material_id"]))
