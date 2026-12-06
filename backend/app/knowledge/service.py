"""Orchestration for topic articles and topic questions (uses the caller's JWT, so RLS applies throughout)."""

from __future__ import annotations

import asyncio
import copy
import json
import logging
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.curriculum import detect
from app.knowledge import articles as engine
from app.knowledge import claims
from app.ml.level import distance, get_level_model
from app.providers.base import ProviderError
from app.providers.registry import get_gemini_fast, get_groq_services, get_sarvam
from app.repositories import curriculum as curriculum_repo
from app.repositories import knowledge as repo
from app.repositories import materials as materials_repo
from app.services import knowledge as topic_view
from app.services.knowledge import terms

logger = logging.getLogger("nexora.knowledge")
# Which server process is running a background build. A build recorded under another process died with it (the
# server restarted) and is resumed at once. One API process in development; 10R moves builds to a durable queue.
BOOT_ID = uuid.uuid4().hex[:12]

LEVELS = {
    "school": "school (secondary)",
    "ug": "undergraduate",
    "pg": "postgraduate",
    "phd": "doctoral",
    "diploma": "diploma",
    "professional": "professional",
}


async def load(db: Any, storage: Any, topic_id: uuid.UUID) -> dict[str, Any] | None:
    """Everything the article and the Q&A need: syllabus context, linked mappings, material pages."""
    topic = await curriculum_repo.get_topic(db, topic_id)
    if topic is None:
        return None
    version_id = uuid.UUID(topic["version_id"])
    version, (units, topics, outcomes), items, mappings = await asyncio.gather(
        curriculum_repo.get_version(db, version_id),
        curriculum_repo.version_parts(db, version_id),
        curriculum_repo.version_items(db, version_id),
        materials_repo.mappings_for_topic(db, topic_id),
    )
    subject = await curriculum_repo.get_subject(db, uuid.UUID(version["subject_id"]))
    view = topic_view.topic_knowledge(
        topic_id=str(topic_id),
        subject=subject,
        version=version,
        units=units,
        topics=topics,
        outcomes=outcomes,
        items=items,
        mappings=mappings,
    )
    context, materials = await asyncio.gather(
        db.select_one("academic_contexts", {"select": "level_code,title", "id": f"eq.{subject['context_id']}"}),
        repo.subject_materials(db, subject["id"]),
    )
    known = {m["id"] for m in materials}
    # Linked materials may belong to another subject of the same context — fetched together, not one by one.
    others = list(dict.fromkeys(m["material_id"] for m in mappings if m["material_id"] not in known))
    for extra in await asyncio.gather(*(materials_repo.get_material(db, uuid.UUID(i)) for i in others)):
        if extra and not extra.get("deleted_at"):
            materials.append({**extra, "current": extra.get("current")})
    async def ready(material: dict[str, Any]) -> None:
        if (material.get("current") or {}).get("id") and "storage_path" not in material["current"]:
            versions = await materials_repo.versions(db, uuid.UUID(material["id"]))
            current = next((v for v in versions if v["id"] == material["current"]["id"]), None)
            material["current"] = current or material["current"]
        await engine.ensure_material_pages(db, storage, material)

    await asyncio.gather(*(ready(m) for m in materials[:15]))  # all at once: an article should be readable in ~15 s
    version_ids = [m["current"]["id"] for m in materials if (m.get("current") or {}).get("id")]
    pages = await repo.pages_for_versions(db, version_ids)
    # A syllabus uploaded as a material names topics without teaching them: the article is not written from it.
    by_version: dict[str, list[str]] = {}
    for p in pages:
        by_version.setdefault(p.get("material_version_id") or "", []).append(p.get("text") or "")
    outlines = {v for v, texts in by_version.items() if detect.is_syllabus_document(texts)}
    if outlines:
        pages = [p for p in pages if (p.get("material_version_id") or "") not in outlines]
    main = view["parent"]["title"] if view["parent"] else view["topic"]["title"]
    topic_terms = set(terms(" ".join([view["topic"]["title"], main, *(s["title"] for s in view["subtopics"])])))
    return {
        "view": view,
        "mappings": mappings,
        "pages": pages,
        "version_ids": version_ids,
        "topic_terms": topic_terms,
        "titles": {m["id"]: m["title"] for m in materials},
        "ctx": {
            "subject": subject["name"],
            "course_code": version.get("course_code") or subject.get("code"),
            "level": LEVELS.get(
                (context or {}).get("level_code", ""), (context or {}).get("level_code") or "undergraduate"
            ),
            "unit_number": view["unit"]["number"],
            "unit_title": view["unit"]["title"],
            "topic": view["topic"]["title"],
            "subtopics": [s["title"] for s in view["subtopics"]],
            "siblings": [s["title"] for s in view["sequence"]["siblings"] if s["id"] != view["topic"]["id"]],
            "outcomes": [f"{o['code']}: {o['description']}" for o in view["outcomes"]],
        },
    }


async def deepen(db: Any, storage: Any, topic_id: uuid.UUID, language: str, level: str) -> None:
    """Finish an interrupted DIFFICULT/ADVANCED upgrade: only the Gemini step runs again (sources are cached), the
    quick version stays readable meanwhile. Used when the server restarted during the deep step."""
    try:
        data = await load(db, storage, topic_id)
        if data is None:
            return
        ctx = {**data["ctx"], "difficulty": level}
        digest = engine.inputs_hash({"title": ctx["topic"]}, data["mappings"], data["version_ids"])
        links = engine.mappings_hash(data["mappings"])
        materials, wiki, papers = await gather_sources(db, topic_id, ctx, data, level)
        raw, models, sources = await _write_deep(ctx, materials, wiki, papers)
        raw, models, sources = await _check_level(ctx, raw, models, sources, materials, wiki, papers)
        english = await _store_english(db, topic_id, ctx, raw, {**models, "deepening": False}, sources, digest, links,
                                       level)
        if language != "en-IN":
            await _store_translation(db, topic_id, language, english, digest, level)
    except Exception as exc:  # noqa: BLE001 — keep the quick version; say why the full one is missing
        logger.warning("resuming the deep %s article failed: %s", level, exc)
        current = await repo.get_article(db, topic_id, "en-IN", level)
        if current is not None:
            await repo.finish_article(db, topic_id, "en-IN", {"models": {
                **(current.get("models") or {}), "deepening": False, "deep_error": str(exc)[:200]}}, level)


_OPEN_TASKS: set[asyncio.Task] = set()


def keep_open_passages(passages: list[dict[str, Any]]) -> None:
    """Save the open-licence passages an article used into the shared, searchable open corpus (11R) — in the
    background, never delaying or failing the article."""
    from app.vectors import open_corpus

    if not passages:
        return
    task = asyncio.create_task(open_corpus.store(passages))
    _OPEN_TASKS.add(task)
    task.add_done_callback(_OPEN_TASKS.discard)


async def generate(db: Any, storage: Any, topic_id: uuid.UUID, language: str, level: str = "moderate") -> None:
    """Background job for one difficulty level. Every level is readable in ~10-15 s (Groq's three writers, or Gemini
    flash-lite when Groq is at its limit). For DIFFICULT/ADVANCED, flash-lite writes the full-depth version (every
    passage; ADVANCED adds research papers and deeper thinking) at the same time, and it replaces the quick version
    as soon as it is ready — finished within ~30 s.
    Non-English articles are translated by Sarvam (all pieces at once). Failures are stored, never raised."""
    try:
        data = await load(db, storage, topic_id)
        if data is None:
            raise ProviderError("knowledge", "topic not found", retryable=False)
        ctx = {**data["ctx"], "difficulty": level}
        digest = engine.inputs_hash({"title": ctx["topic"]}, data["mappings"], data["version_ids"])
        links = engine.mappings_hash(data["mappings"])
        english = await repo.get_article(db, topic_id, "en-IN", level)
        reuse = (
            language != "en-IN" and english and english["status"] == "ready" and english["inputs_hash"] == digest
        )
        if reuse:
            await _store_translation(db, topic_id, language, english, digest, level)
            return
        materials, wiki, papers = await gather_sources(db, topic_id, ctx, data, level)
        keep_open_passages([*wiki, *(papers or [])])
        deep = level in ("difficult", "advanced") and get_gemini_fast().configured
        # DIFFICULT / ADVANCED: the full-depth writer starts now, beside the quick one — not after it — so the deep
        # article is finished within ~30 s of the click instead of quick + deep one after the other.
        deep_task = asyncio.create_task(_write_deep(ctx, materials, wiki, papers)) if deep else None
        try:
            await _quick_then_deep(db, topic_id, ctx, language, level, digest, links, materials, wiki, papers,
                                   deep_task)
        finally:
            if deep_task is not None and not deep_task.done():
                deep_task.cancel()
    except Exception as exc:  # noqa: BLE001 — the page shows the reason and offers a retry
        logger.warning("topic article failed: %s", exc)
        message = re.sub(r"org_[A-Za-z0-9]+", "org_…", str(exc))[:480]  # no account ids stored
        try:
            current = await repo.get_article(db, topic_id, language, level)
            if current and current.get("content"):
                # a rebuild that failed never hides the article the student already had: it stays readable, and the
                # page can say the update did not go through (the reason is kept for "Rebuild")
                await repo.finish_article(db, topic_id, language, {
                    "status": "ready", "error": None,
                    "models": {**(current.get("models") or {}), "update_error": message}}, level)
            else:
                await repo.finish_article(db, topic_id, language, {"status": "failed", "error": message}, level)
        except Exception:  # noqa: BLE001
            logger.exception("could not record the article failure")


async def _quick_then_deep(db: Any, topic_id: uuid.UUID, ctx: dict[str, Any], language: str, level: str, digest: str,
                           links: str, materials: list[dict[str, Any]], wiki: list[dict[str, Any]],
                           papers: list[dict[str, Any]], deep_task: asyncio.Task | None) -> None:
    deep = deep_task is not None
    # 1) readable in ~15 s: three Groq writers at once, saved straight away with the citations that pass the
    #    instant checks. Everything slower happens after the student can already read it.
    raw, models, sources = await engine.write_fast(ctx, materials, wiki, papers)
    english = await _store_english(db, topic_id, ctx, raw, {**models, "deepening": deep, "deep_worker": BOOT_ID},
                                   sources, digest, links,
                                   level)
    if language != "en-IN":
        await _store_translation(db, topic_id, language, english, digest, level)
    if not deep:
        # 2) the level check (rewrites only when the article reads two levels away), then the AI-judged citations
        checked, models2, sources2 = await _check_level(ctx, raw, models, sources, materials, wiki, papers)
        if models2.get("level_check", {}).get("rewritten"):
            english = await _store_english(db, topic_id, ctx, checked, {**models2, "deepening": False},
                                           sources2, digest, links, level)
            if language != "en-IN":
                await _store_translation(db, topic_id, language, english, digest, level)
        elif models2.get("level_check"):
            current = await repo.get_article(db, topic_id, "en-IN", level)
            await repo.finish_article(db, topic_id, "en-IN", {"models": {
                **((current or {}).get("models") or {}), "level_check": models2["level_check"]}}, level)
        await finish_checks(db, topic_id, level)
        return
    # 2) DIFFICULT / ADVANCED: the full-depth article (already being written) replaces the quick one
    try:
        raw, models, sources = await deep_task  # started beside the quick writer
    except (ProviderError, json.JSONDecodeError, ValueError) as exc:
        await repo.finish_article(db, topic_id, "en-IN", {"models": {**english["models"], "deepening": False,
                                                                     "deep_error": str(exc)[:200]}}, level)
        if language != "en-IN":
            await repo.finish_article(db, topic_id, language, {"models": {**english["models"], "deepening": False,
                                                                          "deep_error": str(exc)[:200]}}, level)
        return
    raw, models, sources = await _check_level(ctx, raw, models, sources, materials, wiki, papers)
    english = await _store_english(db, topic_id, ctx, raw, {**models, "deepening": False}, sources, digest, links,
                                   level)
    if language != "en-IN":
        await _store_translation(db, topic_id, language, english, digest, level)
    await finish_checks(db, topic_id, level)


DEEP_RETRY_WAITS = (3,)  # the writer already tries every flash-lite model in turn; one short retry, never minutes
SOURCES_FRESH = timedelta(days=14)
PAPERS_BUDGET = 6.0  # arXiv usually answers in 1-2 s (measured 2026-12-06)


async def gather_sources(db: Any, topic_id: uuid.UUID, ctx: dict[str, Any], data: dict[str, Any], level: str
                         ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Material passages, Wikipedia passages and (ADVANCED) research papers — gathered at the same time. Open-source
    passages are kept per topic for 14 days, so every other level and every rebuild skips Wikipedia and arXiv."""
    cached = await repo.get_sources(db, topic_id)
    fresh = bool(cached) and datetime.now(UTC) - datetime.fromisoformat(
        str(cached["fetched_at"]).replace("Z", "+00:00")) < SOURCES_FRESH

    async def wiki() -> list[dict[str, Any]]:
        if fresh and len(cached.get("wiki") or []) >= 6:
            return cached["wiki"]
        found = await engine.wikipedia_passages(ctx["topic"], ctx["subtopics"], ctx["subject"], ctx["unit_title"],
                                                data["topic_terms"], limit=20)
        if found:
            await repo.save_sources(db, topic_id, {"wiki": found, "fetched_at": datetime.now(UTC).isoformat()})
        return found

    async def papers() -> list[dict[str, Any]]:
        if level != "advanced":
            return []
        if fresh and cached.get("papers"):
            return cached["papers"]
        try:  # the readable article never waits long on arXiv; a slow search is simply tried at the next build
            found = await asyncio.wait_for(engine.paper_passages(ctx["topic"], ctx["subject"]), PAPERS_BUDGET)
        except TimeoutError:
            logger.info("arXiv slower than %ss; writing without papers", PAPERS_BUDGET)
            return []
        if found:
            await repo.save_sources(db, topic_id, {"papers": found})
        return found

    materials, wiki_passages, paper_passages = await asyncio.gather(
        engine.screen_passages(
            engine.material_passages(data["pages"], data["mappings"], data["titles"], data["topic_terms"], limit=16)
        ),
        wiki(),
        papers(),
    )
    return materials, wiki_passages[: 20 if level == "advanced" else 14], paper_passages


async def _write_deep(ctx: dict[str, Any], materials: list[dict[str, Any]], wiki: list[dict[str, Any]],
                      papers: list[dict[str, Any]]) -> tuple[dict, dict, list]:
    """Gemini at full depth, retried while it is busy (a timeout is not retried: it would only repeat)."""
    last: Exception | None = None
    for wait in (*DEEP_RETRY_WAITS, None):
        try:
            return await engine.write_gemini(ctx, materials, wiki, papers)
        except (ProviderError, json.JSONDecodeError, ValueError) as exc:
            last = exc
            if wait is None or (isinstance(exc, ProviderError) and (not exc.retryable or exc.timed_out)):
                break
            logger.info("Gemini busy; retrying the %s article in %ss", ctx["difficulty"], wait)
            await asyncio.sleep(wait)
    raise last if last else ProviderError("knowledge", "Gemini gave no answer")


async def _write(ctx: dict[str, Any], materials: list[dict[str, Any]], wiki: list[dict[str, Any]],
                 papers: list[dict[str, Any]]) -> tuple[dict, dict, list]:
    """One-shot writer (no quick first version): Groq for EASY/MODERATE; Gemini for DIFFICULT/ADVANCED with a compact
    Groq version, clearly labelled, when Gemini cannot help."""
    if ctx["difficulty"] in ("easy", "moderate") or not get_gemini_fast().configured:
        return await engine.write_fast(ctx, materials, wiki, papers)
    try:
        return await _write_deep(ctx, materials, wiki, papers)
    except (ProviderError, json.JSONDecodeError, ValueError) as last:
        raw, models, sources = await engine.write_fast(ctx, materials, wiki, papers)
        return raw, {**models, "deep_error": str(last)[:200]}, sources


def article_text(raw: dict[str, Any]) -> str:
    """The prose of an article (summary, sections, parts) — what the level classifier reads."""
    blocks = [raw.get("summary") or ""]
    blocks += [s.get("markdown") or "" for s in raw.get("sections") or [] if isinstance(s, dict)]
    blocks += [p.get("markdown") or "" for p in raw.get("parts") or [] if isinstance(p, dict)]
    text = "\n".join(b for b in blocks if isinstance(b, str))
    return re.sub(r"\$[^$\n]+\$|[#*_`>|]", " ", text)


async def _check_level(ctx: dict[str, Any], raw: dict[str, Any], models: dict[str, Any], sources: list[dict[str, Any]],
                       materials: list[dict[str, Any]], wiki: list[dict[str, Any]], papers: list[dict[str, Any]]
                       ) -> tuple[dict, dict, list]:
    """Nexora's level classifier (09R) reads the article. EASY/MODERATE articles that read two or more levels away
    from the request are written once more (they take seconds); the check is stored either way."""
    model = get_level_model()
    if model is None:
        return raw, {**models, "level_check": {"status": "model missing"}}, sources
    wanted = ctx["difficulty"]
    pred = await asyncio.to_thread(model.predict, article_text(raw))
    if pred is None:
        return raw, models, sources
    check = {**pred.as_dict(), "wanted": wanted, "model": model.version, "rewritten": False}
    if distance(pred.label, wanted) >= 2 and wanted in ("easy", "moderate"):
        try:
            raw2, models2, sources2 = await engine.write_groq(ctx, materials, wiki, papers)
            pred2 = await asyncio.to_thread(model.predict, article_text(raw2))
            if pred2 is not None and distance(pred2.label, wanted) < distance(pred.label, wanted):
                check = {**pred2.as_dict(), "wanted": wanted, "model": model.version, "rewritten": True,
                         "first_read_as": pred.label}
                return raw2, {**models2, "level_check": check}, sources2
        except Exception as exc:  # noqa: BLE001 — keep the first version
            logger.info("level rewrite skipped: %s", exc)
    return raw, {**models, "level_check": check}, sources


async def _store_english(db: Any, topic_id: uuid.UUID, ctx: dict[str, Any], raw: dict[str, Any], models: dict[str, Any],
                         sources: list[dict[str, Any]], digest: str, links: str, level: str) -> dict[str, Any]:
    content = engine.validate(raw, {s["id"] for s in sources}, ctx["subtopics"])
    # 13R-K: the article is shown at once with the citations that pass the instant checks (verbatim quote, sentence
    # within its quote). Citations that need the AI judge wait in `pending` — judged right after (finish_checks) or
    # later by the worker when Groq's free tier has room — and are never shown before they are confirmed.
    written = copy.deepcopy(content)
    texts = {s["id"]: s["text"] for s in sources}
    content = await claims.verify(content, texts, judge=None, known={})
    waiting = content["faithfulness"].get("pending", 0) > 0
    english = {"content": content, "sources": engine.public_sources(sources),
               "models": {**models, "mappings_hash": links, "level": level, "checking": waiting}}
    if await repo.get_article(db, topic_id, "en-IN", level) is None:
        await repo.start_article(db, topic_id, "en-IN", level)
    await repo.finish_article(db, topic_id, "en-IN", {
        **english, "status": "ready", "inputs_hash": digest, "generated_at": engine.now(), "error": None,
        "pending": {"written": written, "sources": texts, "known": {}} if waiting else None}, level)
    return english


async def finish_checks(db: Any, topic_id: uuid.UUID, level: str, judge: Any = None) -> dict[str, Any] | None:
    """Judge the citations an article still waits for (13R-K). Runs right after an article is shown, and again from
    the worker's sweep while Groq's free tier was busy. Verdicts already given are remembered, never asked twice.
    Returns the article's citation stats, or None when nothing was waiting."""
    row = await repo.get_pending(db, topic_id, level)
    if not row or not row.get("pending") or row.get("status") != "ready":
        return None
    pending = row["pending"]
    known = dict(pending.get("known") or {})
    content = await claims.verify(copy.deepcopy(pending["written"]), pending["sources"],
                                  judge or claims.groq_judge(get_groq_services()), known=known)
    still =content["faithfulness"].get("pending", 0) > 0
    await repo.finish_article(db, topic_id, "en-IN", {
        "content": content, "models": {**(row.get("models") or {}), "checking": still},
        "pending": {**pending, "known": known} if still else None}, level)
    if not still:  # every citation decided: translated versions get the final citations too
        english = {"content": content, "sources": None, "models": row.get("models") or {}}
        for t in await repo.translations(db, topic_id, level):
            if t["status"] == "ready" and t.get("inputs_hash") == row.get("inputs_hash"):
                try:
                    current = await repo.get_article(db, topic_id, t["language"], level)
                    english["sources"] = (current or {}).get("sources") or []
                    await _store_translation(db, topic_id, t["language"], english, row["inputs_hash"], level)
                except Exception as exc:  # noqa: BLE001 — the English article is updated; translation next time
                    logger.info("translation refresh skipped: %s", exc)
    return content["faithfulness"]


async def _store_translation(db: Any, topic_id: uuid.UUID, language: str, english: dict[str, Any], digest: str,
                             level: str) -> None:
    translated = await engine.translate_article(english["content"], language)
    await repo.finish_article(db, topic_id, language, {
        "content": translated, "sources": english["sources"],
        "models": {**english["models"], "translator": "sarvam", "translate_model": get_sarvam().translate_model},
        "status": "ready", "inputs_hash": digest, "generated_at": engine.now(), "error": None}, level)
