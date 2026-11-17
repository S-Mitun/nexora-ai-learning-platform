"""Topic knowledge: the topic article (generate / read), topic questions, and the text of material pages."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, status
from pydantic import BaseModel, Field

from app.api.deps import CurrentUser, UserDB, UserStorage
from app.core.errors import AppError
from app.knowledge import articles as engine
from app.knowledge import service
from app.providers.base import ProviderError
from app.repositories import curriculum as curriculum_repo
from app.repositories import knowledge as repo
from app.repositories import materials as materials_repo

router = APIRouter()
Language = Literal["en-IN", "ta-IN", "te-IN", "hi-IN"]
Level = Literal["easy", "moderate", "difficult", "advanced"]
STALE_GENERATING = timedelta(minutes=6)
STALE_DEEPENING = timedelta(minutes=15)


async def _topic_or_404(db: UserDB, topic_id: UUID) -> dict[str, Any]:
    topic = await curriculum_repo.get_topic(db, topic_id)
    if topic is None:
        raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
    return topic


@router.get(
    "/syllabus/topics/{topic_id}/article", summary="The topic's article in a language (status while it is being built)"
)
async def get_article(
    topic_id: UUID, _: CurrentUser, db: UserDB, language: Language = "en-IN", level: Level = "moderate"
) -> dict[str, Any]:
    await _topic_or_404(db, topic_id)
    article = await repo.get_article(db, topic_id, language, level)
    if article is None:
        return {"status": "none", "language": language, "level": level}
    mappings = await materials_repo.mappings_for_topic(db, topic_id)
    built_with = (article.get("models") or {}).get("mappings_hash")
    article["stale"] = (
        article["status"] == "ready" and built_with is not None and built_with != engine.mappings_hash(mappings)
    )
    models = article.get("models") or {}
    if models.get("deepening") and article.get("generated_at"):
        # A deep upgrade that has not reported for 15 minutes was interrupted (e.g. the server restarted).
        written = datetime.fromisoformat(article["generated_at"].replace("Z", "+00:00"))
        if datetime.now(UTC) - written > STALE_DEEPENING:
            article["models"] = {**models, "deepening": False, "deep_error": "interrupted — press Rebuild to try again"}
    return article


class BuildIn(BaseModel):
    language: Language = "en-IN"
    level: Level = "moderate"
    refresh: bool = False


@router.post(
    "/syllabus/topics/{topic_id}/article",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Build (or rebuild) the topic article in the background — poll GET for the result",
)
async def build_article(
    topic_id: UUID, body: BuildIn, _: CurrentUser, db: UserDB, storage: UserStorage, background: BackgroundTasks
) -> dict[str, Any]:
    await _topic_or_404(db, topic_id)
    current = await repo.get_article(db, topic_id, body.language, body.level)
    if current and current["status"] == "generating":
        started = datetime.fromisoformat(current["started_at"].replace("Z", "+00:00"))
        if datetime.now(UTC) - started < STALE_GENERATING:
            return {"status": "generating", "language": body.language, "level": body.level}
    if current and current["status"] == "ready" and not body.refresh:
        return {"status": "ready", "language": body.language, "level": body.level}
    await repo.start_article(db, topic_id, body.language, body.level)
    background.add_task(service.generate, db, storage, topic_id, body.language, body.level)
    return {"status": "generating", "language": body.language, "level": body.level}


class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    language: Language = "en-IN"
    level: Level = "moderate"


@router.post(
    "/syllabus/topics/{topic_id}/ask", summary="Ask about this topic — answered from your materials and the article"
)
async def ask(topic_id: UUID, body: AskIn, _: CurrentUser, db: UserDB, storage: UserStorage) -> dict[str, Any]:
    await _topic_or_404(db, topic_id)
    try:
        result = await service.ask(db, storage, topic_id, body.question, body.language, body.level)
    except ProviderError as exc:
        raise AppError("AI_SERVICE_UNAVAILABLE", str(exc), status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    if result is None:
        raise AppError("NOT_FOUND", "Topic not found.", status.HTTP_404_NOT_FOUND)
    return result


@router.get("/materials/{material_id}/pages", summary="Text of each page/slide of a material (read on first request)")
async def material_pages(material_id: UUID, _: CurrentUser, db: UserDB, storage: UserStorage) -> dict[str, Any]:
    material = await materials_repo.get_material(db, material_id)
    if material is None or material.get("deleted_at"):
        raise AppError("NOT_FOUND", "Material not found.", status.HTTP_404_NOT_FOUND)
    versions = await materials_repo.versions(db, material_id)
    current = next((v for v in versions if v["id"] == material.get("current_version_id")), None)
    if current is None:
        return {"pages": [], "status": material["status"]}
    await engine.ensure_material_pages(db, storage, {**material, "current": current})
    pages = await repo.pages_for_versions(db, [current["id"]])
    refreshed = await materials_repo.get_material(db, material_id)
    return {
        "status": (refreshed or material)["status"],
        "pages": [
            {"page_no": p["page_no"], "text": p["text"], "method": p["method"], "engine": p["engine"]} for p in pages
        ],
    }


@router.post(
    "/syllabus/topics/{topic_id}/find-pages",
    summary="Look through the subject's materials for the exact pages that teach this topic (suggestions to confirm)",
)
async def find_pages(topic_id: UUID, _: CurrentUser, db: UserDB) -> dict[str, Any]:
    from app.linking.suggest import suggest

    topic = await _topic_or_404(db, topic_id)
    subject_id = (topic.get("syllabus_versions") or {}).get("subject_id")
    if not subject_id:
        raise AppError("NOT_FOUND", "This topic has no subject.", status.HTTP_404_NOT_FOUND)
    materials = [m for m in await repo.subject_materials(db, subject_id) if m.get("status") == "ready"]
    results = []
    for m in materials:  # one at a time: each check asks the language model a few short questions
        summary = await suggest(db, UUID(m["id"]), topic_ids={str(topic_id)})
        results.append({"material_id": m["id"], "title": m["title"], **summary})
    found = sum(r.get("suggested", 0) + r.get("updated", 0) for r in results)
    return {"materials_checked": len(materials), "links_found": found, "results": results}
