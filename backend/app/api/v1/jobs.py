"""10R: what Nexora is doing in the background (processing view), the notifications inbox, preparing every topic's
articles, and the student's decision about a material that looks off-topic (Remove / Move / Keep)."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import CurrentUser, UserDB
from app.api.limits import limited
from app.core.errors import AppError
from app.repositories import academics as academics_repo
from app.repositories import curriculum as curriculum_repo
from app.repositories import materials as materials_repo
from app.worker import queue

router = APIRouter()
JOB_COLUMNS = (
    "id,kind,target,status,stages,attempts,max_attempts,error,result,created_at,started_at,finished_at,run_after"
)
LEVELS = ("easy", "moderate", "difficult", "advanced")


@router.get("/jobs", summary="Background work: what is queued, running, finished or failed (with stages)")
async def list_jobs(
    _: CurrentUser, db: UserDB, material_id: UUID | None = None, kind: str | None = None, active: bool = False,
    limit: int = 40,
) -> dict[str, Any]:
    params = {"select": JOB_COLUMNS, "order": "created_at.desc", "limit": str(min(max(limit, 1), 100))}
    if material_id:
        params["target->>material_id"] = f"eq.{material_id}"
    if kind in queue.KINDS:
        params["kind"] = f"eq.{kind}"
    if active:
        params["status"] = "in.(queued,running)"
    rows = await db.select("processing_jobs", params)
    counts = {s: sum(r["status"] == s for r in rows) for s in ("queued", "running", "done", "failed")}
    return {"jobs": rows, "counts": counts}


@router.post("/jobs/{job_id}/cancel", summary="Cancel a job that has not started yet")
async def cancel_job(job_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    rows = await db.update("processing_jobs", {"status": "cancelled", "finished_at": datetime.now(UTC).isoformat()},
                           {"id": f"eq.{job_id}", "status": "eq.queued", "select": "id"})
    if not rows:
        raise AppError("NOT_CANCELLABLE", "Only waiting jobs can be cancelled.", status.HTTP_409_CONFLICT)
    return {"status": "cancelled"}


class PrepareIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject_id: UUID | None = None
    levels: list[Literal["easy", "moderate", "difficult", "advanced"]] = Field(default_factory=lambda: list(LEVELS))
    language: Literal["en-IN", "ta-IN", "te-IN", "hi-IN"] = "en-IN"


@router.post("/syllabus/prepare-all", status_code=status.HTTP_202_ACCEPTED, dependencies=[limited("prepare_all", 4)],
             summary="Build every topic's article at every level in the background (paced to the AI services' limits)")
async def prepare_all(body: PrepareIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    ctx = await academics_repo.get_active_context(db)
    if ctx is None:
        raise AppError("NO_ACTIVE_CONTEXT", "Create an academic context first.", status.HTTP_409_CONFLICT)
    subjects = await curriculum_repo.list_subjects(db, UUID(ctx["id"]))
    if body.subject_id:
        subjects = [s for s in subjects if s["id"] == str(body.subject_id)]
    topic_ids: list[str] = []
    for subject in subjects:
        versions = await curriculum_repo.versions(db, UUID(subject["id"]))
        active = next((v for v in versions if v.get("is_active")), None)
        if active:
            _, topics, _ = await curriculum_repo.version_parts(db, UUID(active["id"]))
            topic_ids += [t["id"] for t in topics]
    existing = await db.select_all("topic_articles", {"select": "topic_id,level,status",
                                                      "language": f"eq.{body.language}", "order": "topic_id,level"})
    ready = {(a["topic_id"], a["level"]) for a in existing if a["status"] == "ready"}
    wanted = [(t, lv) for t in topic_ids for lv in body.levels if (t, lv) not in ready]
    queued = 0
    for i, (topic_id, level) in enumerate(wanted):
        job = await queue.enqueue(db, "build_article", {"topic_id": topic_id, "level": level,
                                                        "language": body.language},
                                  dedupe=f"article:{topic_id}:{level}:{body.language}",
                                  priority=70 + min(LEVELS.index(level), 3))
        queued += job is not None
        if i % 25 == 24:
            await asyncio.sleep(0)
    return {"topics": len(topic_ids), "levels": body.levels, "already_ready": len(topic_ids) * len(body.levels)
            - len(wanted), "queued": queued, "minutes_estimate": queued}


NIGHT = "enabled,level,language,per_night"
NIGHT_OFF = {"enabled": False, "level": "moderate", "language": "en-IN", "per_night": 4}


class NightIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    level: Literal["easy", "moderate", "difficult", "advanced"] = "moderate"
    language: Literal["en-IN", "ta-IN", "te-IN", "hi-IN"] = "en-IN"
    per_night: int = Field(default=4, ge=1, le=10)


@router.get("/syllabus/night-articles", summary="Articles prepared at night: on or off, level, language, how many")
async def get_night_articles(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    return await db.select_one("night_articles", {"select": NIGHT}) or dict(NIGHT_OFF)


@router.put("/syllabus/night-articles", summary="Switch articles at night on or off (off until you choose it)")
async def put_night_articles(body: NightIn, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    rows = await db.insert("night_articles", body.model_dump(), upsert=True, on_conflict="user_id")
    return {k: (rows[0] if rows else body.model_dump())[k] for k in NIGHT_OFF}


@router.get("/notifications", summary="The student's inbox (newest first) and how many are unread")
async def notifications(_: CurrentUser, db: UserDB, limit: int = 30) -> dict[str, Any]:
    rows = await db.select("notifications", {"select": "id,kind,title,body,link,data,read_at,created_at",
                                             "order": "created_at.desc", "limit": str(min(max(limit, 1), 100))})
    return {"items": rows, "unread": sum(1 for r in rows if not r.get("read_at"))}


@router.post("/notifications/{notification_id}/read", summary="Mark one notification read")
async def read_notification(notification_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    await db.update("notifications", {"read_at": datetime.now(UTC).isoformat()},
                    {"id": f"eq.{notification_id}", "select": "id"})
    return {"status": "read"}


@router.post("/notifications/read-all", summary="Mark every notification read")
async def read_all(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    await db.update("notifications", {"read_at": datetime.now(UTC).isoformat()},
                    {"read_at": "is.null", "select": "id"})
    return {"status": "read"}


class RelevanceDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["keep", "move"]
    context_id: UUID | None = None


@router.post("/materials/{material_id}/relevance",
             summary="The student's decision about an off-topic material: keep it here, or move it to another context")
async def decide_relevance(material_id: UUID, body: RelevanceDecision, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    material = await materials_repo.get_material(db, material_id)
    if material is None or material.get("deleted_at"):
        raise AppError("NOT_FOUND", "Material not found.", status.HTTP_404_NOT_FOUND)
    if body.decision == "keep":
        await materials_repo.update_material(db, material_id, {"relevance_status": "kept"})
        await queue.enqueue(db, "suggest_links", {"material_id": str(material_id)}, dedupe=f"links:{material_id}")
    else:
        if body.context_id is None:
            raise AppError("CONTEXT_REQUIRED", "Choose where to move it.", status.HTTP_422_UNPROCESSABLE_CONTENT)
        target = await academics_repo.get_context(db, body.context_id)
        if target is None:
            raise AppError("NOT_FOUND", "That academic context does not exist.", status.HTTP_404_NOT_FOUND)
        # moved files are judged again in their new workspace; their old topic links no longer apply (removed
        # first: the mappings policy only lets a student touch links inside the material's own workspace)
        await db.delete("material_topic_mappings", {"material_id": f"eq.{material_id}"})
        await materials_repo.update_material(db, material_id, {
            "context_id": str(body.context_id), "subject_id": None, "relevance_status": "pending"})
        await queue.enqueue(db, "check_relevance", {"material_id": str(material_id)}, dedupe=f"rel:{material_id}")
    await db.update("notifications", {"read_at": datetime.now(UTC).isoformat()},
                    {"kind": "eq.off_topic", "data->>material_id": f"eq.{material_id}", "select": "id"})
    return {"status": "kept" if body.decision == "keep" else "moved"}



@router.post("/jobs/export-link-labels", status_code=status.HTTP_202_ACCEPTED,
             summary="Save the student's confirmed/rejected links as training examples for the mapping scorer")
async def export_link_labels(_: CurrentUser, db: UserDB) -> dict[str, Any]:
    job = await queue.enqueue(db, "export_link_labels", {}, dedupe="labels")
    return {"status": "queued" if job else "already_queued"}
