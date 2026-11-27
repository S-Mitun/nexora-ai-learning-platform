"""Read a material version and store everything Nexora understands about it (09R).

Called in the background after every upload / new version, and on request ("Read again") for materials uploaded
before 09R. Steps: layout + NLP (worker thread) → prompt-injection screening (Groq prompt-guard) → language check
(Sarvam text-lid) → store pages, elements and the summary → material status Ready (or "Could not read").
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime
from typing import Any

from app.documents.analyse import Analysis, analyse, confirm_language, screen
from app.repositories import documents as repo

logger = logging.getLogger("nexora.documents")


def page_rows(material_id: str, version_id: str, a: Analysis) -> list[dict[str, Any]]:
    return [
        {
            "material_id": material_id,
            "material_version_id": version_id,
            "page_no": p.page_no,
            "text": p.text,
            "method": p.method,
            "engine": p.engine,
            "language": p.language,
            "ocr_confidence": p.ocr_confidence,
            "keyphrases": p.keyphrases[:10],
            "level": p.level,
            "level_confidence": p.level_confidence,
            "injection_score": round(p.injection_score, 4),
            "mixed_script": p.mixed_script,
        }
        for p in a.pages
        if p.text.strip()
    ]


def element_rows(material_id: str, version_id: str, a: Analysis) -> list[dict[str, Any]]:
    stored = {p.page_no for p in a.pages if p.text.strip()}
    return [
        {
            "material_id": material_id,
            "material_version_id": version_id,
            "page_no": e.page_no,
            "seq": e.seq,
            "kind": e.kind,
            "text": e.text,
            "heading_level": e.heading_level,
            "bbox": e.bbox,
            "section_path": [s[:120] for s in e.section_path][-6:],
        }
        for e in a.elements
        if e.text.strip() and e.page_no in stored and e.seq <= 5000
    ]


async def _set_material(db: Any, material_id: str, values: dict[str, Any]) -> None:
    try:
        await db.update("materials", values, {"id": f"eq.{material_id}", "select": "id"})
    except Exception as exc:  # noqa: BLE001 — status is informative; never crash the background task
        logger.warning("could not update material %s: %s", material_id, exc)


async def _suggest_links(db: Any, material_id: str) -> None:
    """After reading: find the topics this material teaches, if the student lets Nexora suggest links."""
    import uuid

    from app.linking.suggest import suggest
    from app.repositories import materials as materials_repo

    try:
        material = await materials_repo.get_material(db, uuid.UUID(material_id))
        if material and material.get("link_mode", "suggest") == "suggest":
            summary = await suggest(db, uuid.UUID(material_id))
            logger.info("link suggestions for %s: %s", material_id, summary)
    except Exception as exc:  # noqa: BLE001 — linking is a bonus; reading already succeeded
        logger.warning("link suggestions for %s failed: %s", material_id, exc)


async def _noop(stage: str, status: str) -> None:
    return None


async def process(db: Any, material_id: str, version_id: str, kind: str, mime: str, data: bytes, *,
                  on_stage: Any = None, follow_up: bool = True, raise_errors: bool = False) -> int:
    """Understand one version. Returns the number of pages stored (0 when nothing could be read).
    `on_stage(name, status)` reports progress (the 10R processing view); with `follow_up=False` the caller (the job
    worker) queues the relevance check and topic links as their own jobs instead of running them here."""
    if kind in ("doc", "ppt"):
        return 0
    report = on_stage or _noop
    await _set_material(db, material_id, {"status": "processing"})
    try:
        await repo.start(db, material_id, version_id)
        await report("layout", "running")
        a = await asyncio.to_thread(analyse, data, kind, mime)
        for done in ("layout", "language and key phrases", "difficulty"):
            await report(done, "done")
        await report("safety check", "running")
        await screen(a)
        await confirm_language(a)
        await report("safety check", "done")
        await report("save", "running")
        pages = page_rows(material_id, version_id, a)
        await repo.replace(db, version_id, pages, element_rows(material_id, version_id, a))
        summary = {**a.summary, "notes": a.notes}
        await repo.finish(db, version_id, {"status": "ready", "summary": summary,
                                           "analysed_at": datetime.now(UTC).isoformat(), "error": None})
        values: dict[str, Any] = {"status": "ready" if pages else "failed"}
        if summary.get("language"):
            values["language"] = summary["language"]
        await _set_material(db, material_id, values)
        await report("save", "done")
        if follow_up:
            from app.vectors.index import request_index

            try:
                await request_index(db, material_id)
            except Exception as exc:  # noqa: BLE001 — the read succeeded; the worker's sweep indexes it later
                logger.warning("could not queue indexing for %s: %s", material_id, exc)
            await _suggest_links(db, material_id)
        return len(pages)
    except Exception as exc:  # noqa: BLE001 — the student sees "Could not read" and can try "Read again"
        logger.warning("reading material %s failed: %s", material_id, exc)
        try:
            await repo.finish(db, version_id, {"status": "failed", "error": str(exc)[:500]})
        except Exception:  # noqa: BLE001
            pass
        await _set_material(db, material_id, {"status": "failed"})
        if raise_errors:
            raise
        return 0


async def process_stored(db: Any, storage: Any, material: dict[str, Any], version: dict[str, Any]) -> int:
    """Read a version that is already in storage (materials uploaded before 09R, or "Read again")."""
    data = await storage.download(version["storage_path"], version.get("size_bytes") or 0)
    return await process(db, material["id"], version["id"], material["kind"], version.get("mime") or "", data)
