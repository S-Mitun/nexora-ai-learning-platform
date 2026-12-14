"""What each job kind does. Every handler gets a client scoped to the job's student (see app/db/service_client.py)."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from typing import Any

from app.core.config import settings
from app.services import ai_budget
from app.worker import queue

logger = logging.getLogger("nexora.worker")
LABELS_DIR = settings.data_dir / "datasets" / "mapping_labels"


class RetryLater(Exception):
    """The job could not run now (e.g. a provider's rate limit); run it again after `seconds`."""

    def __init__(self, message: str, seconds: float) -> None:
        super().__init__(message)
        self.seconds = seconds


class BudgetWait(Exception):
    """The student's daily AI budget is used up: the job waits for the next day and keeps its tries."""

    def __init__(self, seconds: float) -> None:
        super().__init__("today's AI budget is used up; this continues tomorrow")
        self.seconds = seconds


class FileNotRead(BudgetWait):
    """The file this job needs is still being read: the job waits and keeps its tries."""

    def __init__(self, seconds: float = 45) -> None:
        super().__init__(seconds)
        self.args = ("the file is still being read",)


async def notify(db: Any, kind: str, title: str, body: str, link: str | None = None, data: dict | None = None) -> None:
    await db.insert("notifications", {"kind": kind, "title": title[:200], "body": body[:1000], "link": link,
                                      "data": data or {}})


async def read_document(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    from app.documents import service as documents
    from app.repositories import materials as materials_repo

    t = job["target"]
    material = await materials_repo.get_material(db, uuid.UUID(t["material_id"]))
    if material is None or material.get("deleted_at"):
        return {"skipped": "material removed"}
    versions = await materials_repo.versions(db, uuid.UUID(t["material_id"]))
    version = next((v for v in versions if v["id"] == t.get("version_id", material.get("current_version_id"))), None)
    if version is None:
        return {"skipped": "version removed"}
    data = await storage.download(version["storage_path"], version.get("size_bytes") or 0)
    pages = await documents.process(db, material["id"], version["id"], material["kind"], version.get("mime") or "",
                                    data, on_stage=progress.stage, follow_up=False, raise_errors=True)
    # what comes next is its own job: relevance first (a quarantined file gets no topic links), then links
    await queue.enqueue(db, "check_relevance", {"material_id": material["id"]}, dedupe=f"rel:{material['id']}")
    await queue.enqueue(db, "index_material", {"material_id": material["id"]}, dedupe=f"index:{material['id']}")
    return {"pages": pages}


async def check_relevance(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    from app.linking import relevance
    from app.repositories import materials as materials_repo

    material_id = uuid.UUID(job["target"]["material_id"])
    await progress.stage("compare with your subjects")
    result = await relevance.check(db, material_id)
    await progress.stage("compare with your subjects", "done")
    await progress.stage("decide", "done", note=result.get("status"))
    material = await materials_repo.get_material(db, material_id)
    if result.get("status") == "quarantined" and material:
        move = result.get("move_to")
        body = material["title"] + (f" · fits “{move.get('title')}”" if move else "")
        await notify(db, "off_topic", "Not related to your subjects", body, f"/subjects?tab=files&open={material_id}",
                     {"material_id": str(material_id), "move_to": move, "file": material["title"]})
    elif result.get("status") in ("accepted", "kept") and material and material.get("link_mode") != "manual":
        await queue.enqueue(db, "suggest_links", {"material_id": str(material_id)}, dedupe=f"links:{material_id}")
    return result


async def suggest_links(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    from app.linking.suggest import suggest
    from app.repositories import materials as materials_repo

    material_id = uuid.UUID(job["target"]["material_id"])
    material = await materials_repo.get_material(db, material_id)
    if material is None or material.get("relevance_status") == "quarantined":
        return {"skipped": "quarantined or removed"}
    await progress.stage("score pages")
    summary = await suggest(db, material_id, topic_ids=set(job["target"].get("topic_ids") or []) or None)
    for name in ("score pages", "read sections", "check", "save suggestions"):
        await progress.stage(name, "done")
    from app.vectors.index import request_retag

    await request_retag(db, str(material_id))
    if summary.get("suggested"):
        count = summary["suggested"]
        await notify(db, "links_ready", f"{count} topic{'' if count == 1 else 's'} to confirm", material["title"],
                     f"/subjects?tab=files&open={material_id}",
                     {"material_id": str(material_id), "count": count, "file": material["title"]})
    return summary


async def build_article(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    from app.knowledge import service
    from app.repositories import knowledge as knowledge_repo

    t = job["target"]
    topic_id, language, level = uuid.UUID(t["topic_id"]), t.get("language", "en-IN"), t["level"]
    current = await knowledge_repo.get_article(db, topic_id, language, level)
    if current and current["status"] == "ready" and not t.get("refresh"):
        return {"skipped": "already built"}
    share = ai_budget.BACKGROUND_SHARE["night" if t.get("night") else "prepare"]
    if await ai_budget.is_used_up(db, share):  # background articles leave the rest of the day's budget to the student
        raise BudgetWait(ai_budget.seconds_left() + 600)
    await progress.stage("gather sources")
    await knowledge_repo.start_article(db, topic_id, language, level)
    await service.generate(db, storage, topic_id, language, level)
    article = await knowledge_repo.get_article(db, topic_id, language, level)
    for name in ("gather sources", "write", "check level", "save"):
        await progress.stage(name, "done")
    if article and article["status"] == "failed":
        error = article.get("error") or "the article could not be written"
        if "rate limit" in error.lower() or "busy" in error.lower():
            raise RetryLater(error, 90)  # Groq's per-minute budget: try again after it refills
        raise RuntimeError(error)
    return {"status": article["status"] if article else "missing"}


async def export_link_labels(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    """The student's link decisions → labelled (topic, page) examples for retraining the mapping scorer on real
    materials. Saved on this computer outside git (<NEXORA_DATA_DIR>/datasets/mapping_labels/<student>.jsonl)."""
    from app.repositories import knowledge as knowledge_repo

    await progress.stage("collect decisions")
    rows = await db.select_all("material_topic_mappings", {
        "select": "material_id,material_version_id,topic_id,status,method,location_from,location_to,evidence,"
                  "syllabus_topics(title)", "status": "in.(verified,rejected)"})
    versions = sorted({r["material_version_id"] for r in rows if r.get("material_version_id")})
    pages = await knowledge_repo.pages_for_versions(db, versions)
    text = {(p["material_version_id"], p["page_no"]): p["text"] for p in pages}
    examples = []
    for r in rows:
        label = 1 if r["status"] == "verified" else 0
        nums = [e["page"] for e in r.get("evidence") or []] or (
            list(range(r["location_from"], (r.get("location_to") or r["location_from"]) + 1)) if r.get("location_from")
            else [])
        for n in nums:
            key = (r["material_version_id"], n)
            if key in text:
                examples.append({"topic": (r.get("syllabus_topics") or {}).get("title"), "page": n, "label": label,
                                 "text": text[key], "decided": r["method"]})
    LABELS_DIR.mkdir(parents=True, exist_ok=True)
    path = LABELS_DIR / f"{job['user_id']}.jsonl"
    path.write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in examples), encoding="utf-8")
    await progress.stage("collect decisions", "done")
    await progress.stage("save labels", "done", note=f"{len(examples)} examples")
    return {"examples": len(examples), "positive": sum(e["label"] for e in examples)}


async def render_original(
    db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress
) -> dict[str, Any]:
    """PowerPoint/Word (or LibreOffice) turns the file into a PDF once: the viewer then shows the slides/pages exactly
    as made. Legacy .ppt/.doc files are read from that PDF (they cannot be read directly)."""
    from app.documents import convert
    from app.documents import service as documents
    from app.repositories import materials as materials_repo

    t = job["target"]
    material = await materials_repo.get_material(db, uuid.UUID(t["material_id"]))
    if material is None or material.get("deleted_at"):
        return {"skipped": "material removed"}
    versions = await materials_repo.versions(db, uuid.UUID(t["material_id"]))
    version = next((v for v in versions if v["id"] == t.get("version_id", material.get("current_version_id"))), None)
    if version is None:
        return {"skipped": "version removed"}
    where = {"id": f"eq.{version['id']}"}
    await progress.stage("make exact view")
    await db.update("material_versions", {"rendition_status": "pending", "rendition_error": None}, where)
    data = await storage.download(version["storage_path"], version.get("size_bytes") or 0)
    try:
        pdf, engine = await convert.to_pdf(material["kind"], data)
    except LookupError as exc:
        await db.update("material_versions", {"rendition_status": "unavailable", "rendition_error": str(exc)}, where)
        return {"status": "unavailable"}
    except RuntimeError as exc:
        await db.update("material_versions", {"rendition_status": "failed", "rendition_error": str(exc)[:500]}, where)
        raise
    await progress.stage("make exact view", "done", note=engine)
    await progress.stage("save")
    path = version["storage_path"].rsplit("/", 1)[0] + "/rendition.pdf"
    await storage.upload(path, pdf, "application/pdf", upsert=True)
    await db.update("material_versions", {"rendition_path": path, "rendition_status": "ready",
                                          "rendition_engine": engine, "rendition_error": None}, where)
    await progress.stage("save", "done")
    result: dict[str, Any] = {"status": "ready", "engine": engine, "bytes": len(pdf)}
    if material["kind"] in ("pptx", "ppt"):  # one clean picture per slide for the slide viewer
        await progress.stage("slide pictures")
        images = await convert.slide_images(pdf)
        gate = asyncio.Semaphore(4)  # a few at a time: on a slow connection the waits, not the bytes, add up

        async def put(number: int, image: bytes) -> None:
            async with gate:
                await storage.upload(convert.slide_path(path, number), image, "image/webp", upsert=True)

        await asyncio.gather(*(put(n, image) for n, image in enumerate(images, start=1)))
        await db.update("material_versions", {"rendition_images": len(images)}, where)
        await progress.stage("slide pictures", "done", note=f"{len(images)} slides")
        result["slides"] = len(images)
    else:
        await progress.stage("slide pictures", "done", note="not a slide deck")
    if material["kind"] in ("ppt", "doc"):  # now readable: read the PDF, then check relevance → topic links
        result["pages"] = await documents.process(db, material["id"], version["id"], "pdf", "application/pdf", pdf,
                                                  follow_up=False, raise_errors=True)
        await queue.enqueue(db, "check_relevance", {"material_id": material["id"]}, dedupe=f"rel:{material['id']}")
        await queue.enqueue(db, "index_material", {"material_id": material["id"]}, dedupe=f"index:{material['id']}")
    return result


async def index_material(
    db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress
) -> dict[str, Any]:
    """Make a material searchable (11R): parent/child passages, their syllabus topics, their meaning vectors.
    `retag: true` only refreshes topics after link changes (and embeds anything still missing).

    Index and re-tag share one job key per material, so they never run at the same time. A request made while this job
    runs is not queued twice, so before finishing the job checks whether a new version or a link change arrived in the
    meantime, and if so runs again (a new version → full index, link changes → re-tag)."""
    from app.providers.base import ProviderError
    from app.repositories import materials as materials_repo
    from app.vectors import index

    retag = bool(job["target"].get("retag"))
    result: dict[str, Any] = {}
    try:
        for _ in range(4):
            material = await materials_repo.get_material(db, uuid.UUID(job["target"]["material_id"]))
            if material is None or material.get("deleted_at") or not material.get("current_version_id"):
                return {"skipped": "material removed"}
            version_id = material["current_version_id"]
            links_before = await index.links_fingerprint(db, material["id"])
            if retag and await index.has_passages(db, version_id):
                await progress.stage("link to topics")
                changed = await index.retag(db, material["id"], version_id)
                await progress.stage("link to topics", "done", note=f"{changed} passages updated")
                await progress.stage("find meaning")
                embedded = await index.embed_missing(db, version_id)
                await progress.stage("find meaning", "done")
                result = {"retagged": changed, **embedded}
            else:  # first indexing, a new version, or a re-tag request for a version without passages yet
                result = await index.index(db, material["id"], version_id, on_stage=progress.stage)
            now = await materials_repo.get_material(db, uuid.UUID(job["target"]["material_id"]))
            if now is None or now.get("deleted_at"):
                return result
            if now.get("current_version_id") != version_id:
                retag = False  # a new version arrived while indexing: index it
                continue
            if await index.links_fingerprint(db, material["id"]) != links_before:
                retag = True  # links changed while running: refresh the topics again
                continue
            return result
        return result
    except ProviderError as exc:
        if exc.retryable:  # the embedding service's per-minute limit: what is saved stays, the rest comes later
            raise RetryLater(str(exc), getattr(exc, "retry_after", None) or 60) from exc
        raise


async def fit_revision(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    """U5: the student's own FSRS settings from their reviews, kept only when they predict the newest reviews better
    than the defaults (app/revision/personal.py)."""
    from app.revision import personal

    await progress.stage("read your reviews")
    rows = await personal.load_reviews(db)
    await progress.stage("read your reviews", "done", note=f"{len(rows)} reviews")
    await progress.stage("fit")
    result = await asyncio.to_thread(personal.fit, rows)
    await progress.stage("fit", "done")
    await progress.stage("compare with the defaults")
    if result["status"] == "fitted":
        await personal.save(db, result)
    await progress.stage("compare with the defaults", "done", note="kept" if result.get("kept") else "defaults stay")
    return {k: result.get(k) for k in ("status", "kept", "counted", "needed", "held_out", "loss_default",
                                       "loss_personal")}


async def apply_retention(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    """23R: delete old files in Trash and unused chats, only by rules the student switched on."""
    from app.privacy import retention

    return await retention.apply(db, storage, progress)


async def read_past_paper(db: Any, storage: Any, job: dict[str, Any], progress: queue.Progress) -> dict[str, Any]:
    """21R: the questions and marks of a past paper, matched to the syllabus (app/papers)."""
    from app.papers import service as papers

    paper = await db.select_one("past_papers", {"select": papers.PAPER, "id": f"eq.{job['target']['paper_id']}"})
    file = await db.select_one("materials", {"select": "id,title,status,deleted_at,current_version_id",
                                             "id": f"eq.{paper['material_id']}"}) if paper else None
    if paper is None or file is None or file.get("deleted_at"):
        return {"skipped": "paper removed"}
    if file["status"] in ("uploaded", "processing"):
        raise FileNotRead()
    if file["status"] != "ready":
        await papers.finish(db, paper["id"], "failed")
        return {"status": "failed"}
    return await papers.read(db, {**paper, "materials": file}, progress.stage)


HANDLERS = {
    "read_document": read_document,
    "check_relevance": check_relevance,
    "suggest_links": suggest_links,
    "build_article": build_article,
    "export_link_labels": export_link_labels,
    "render_original": render_original,
    "index_material": index_material,
    "fit_revision": fit_revision,
    "apply_retention": apply_retention,
    "read_past_paper": read_past_paper,
}
