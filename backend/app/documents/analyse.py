"""Read a document once and describe it: layout elements, outline, per-page language/keyphrases/level/OCR quality,
injection screening, and a document summary. The result is stored by `app.documents.service`.

`analyse()` is synchronous (CPU-bound; run it in a worker thread). `screen()` and `confirm_language()` call the cloud
models (Groq prompt-guard, Sarvam text-lid) and degrade to the offline results when those are unavailable.
"""

from __future__ import annotations

import asyncio
import logging
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from app.core.untrusted import window
from app.documents import layout as layout_mod
from app.documents import nlp
from app.ml.level import LEVELS, get_level_model

logger = logging.getLogger("nexora.documents")

INJECTION_FLAG = 0.9
SCREEN_MAX_PAGES = 120
SCREEN_RETRIES = 3  # a rate-limited page waits for the per-minute budget instead of being skipped
SCREEN_MAX_WAIT = 30.0
LEVEL_MIN_WORDS = 40


@dataclass
class PageInfo:
    page_no: int
    text: str
    method: str
    engine: str | None
    language: str | None
    mixed_script: bool
    ocr_confidence: float | None
    keyphrases: list[str]
    level: str | None = None
    level_confidence: float | None = None
    injection_score: float = 0.0


@dataclass
class Analysis:
    pages: list[PageInfo]
    elements: list[layout_mod.Element]
    summary: dict[str, Any]
    screened_by: str = "phrases"
    notes: list[str] = field(default_factory=list)


def analyse(data: bytes, kind: str, mime: str = "") -> Analysis:
    lay = layout_mod.extract(data, kind, mime)
    texts = {p.page_no: lay.page_text(p.page_no) for p in lay.pages}
    per_page_keys, doc_keys = nlp.keyphrases(texts) if texts else ({}, [])
    model = get_level_model()
    pages: list[PageInfo] = []
    weighted = [0.0] * len(LEVELS)
    for p in lay.pages:
        text = texts[p.page_no]
        script, mixed = nlp.script_language(text)
        info = PageInfo(
            p.page_no, text, p.method, p.engine, p.language or script, mixed, p.ocr_confidence,
            per_page_keys.get(p.page_no, []), injection_score=nlp.injection_hint(text),
        )
        words = len(text.split())
        if model is not None and words >= LEVEL_MIN_WORDS and (info.language in (None, "en-IN")):
            pred = model.predict(text)
            if pred is not None:
                info.level, info.level_confidence = pred.label, round(pred.confidence, 3)
                for i, lab in enumerate(LEVELS):
                    weighted[i] += pred.probabilities[lab] * words
        pages.append(info)

    level = None
    if sum(weighted):
        probs = {lab: round(w / sum(weighted), 3) for lab, w in zip(LEVELS, weighted)}
        best = max(probs, key=probs.get)
        level = {"label": best, "confidence": probs[best], "probabilities": probs,
                 "model": getattr(model, "version", None)}
    chars = Counter()
    for pg in pages:
        if pg.language:
            chars[pg.language] += len(pg.text)
    ocr_pages = [pg for pg in pages if pg.method == "ocr"]
    confs = [pg.ocr_confidence for pg in ocr_pages if pg.ocr_confidence is not None]
    summary = {
        "page_count": len(pages),
        "element_count": len(lay.elements),
        "element_kinds": dict(Counter(e.kind for e in lay.elements)),
        "outline": [{"title": o.title, "level": o.level, "page": o.page} for o in lay.outline],
        "outline_source": lay.outline_source,
        "keyphrases": doc_keys,
        "language": chars.most_common(1)[0][0] if chars else None,
        "languages": dict(Counter(pg.language for pg in pages if pg.language)),
        "mixed_script_pages": sum(pg.mixed_script for pg in pages),
        "level": level if model is not None else None,
        "level_model": "trained" if model is not None else "missing",
        "ocr": {
            "pages": len(ocr_pages),
            "engines": dict(Counter(pg.engine for pg in ocr_pages if pg.engine)),
            "confidence": round(sum(confs) / len(confs), 3) if confs else None,
            "quality": nlp.ocr_quality(sum(confs) / len(confs)) if confs else None,
        },
        "furniture_removed": lay.furniture_removed,
    }
    return Analysis(pages, lay.elements, summary, notes=list(lay.notes))


async def screen(analysis: Analysis) -> None:
    """Prompt-injection score per page from Groq prompt-guard (the phrase check stays as a floor)."""
    from app.providers.base import ProviderError
    from app.providers.registry import get_groq_services

    guard = get_groq_services()
    if guard.configured:
        sem = asyncio.Semaphore(3)
        failures = 0

        async def one(page: PageInfo) -> None:
            nonlocal failures
            async with sem:
                for attempt in range(SCREEN_RETRIES + 1):
                    try:
                        score = await guard.injection_score(window(page.text))
                        page.injection_score = max(page.injection_score, score)
                        return
                    except ProviderError as exc:
                        wait = exc.retry_after  # prompt-guard allows 30 requests a minute: wait for the refill
                        if wait is None or wait > SCREEN_MAX_WAIT or attempt == SCREEN_RETRIES:
                            failures += 1
                            logger.info("prompt-guard skipped page %s: %s", page.page_no, exc)
                            return
                        await asyncio.sleep(wait + 0.5)
                    except Exception as exc:  # noqa: BLE001 — keep the phrase-check score
                        failures += 1
                        logger.info("prompt-guard skipped page %s: %s", page.page_no, exc)
                        return

        await asyncio.gather(*(one(p) for p in analysis.pages[:SCREEN_MAX_PAGES] if p.text.strip()))
        analysis.screened_by = "prompt-guard" if failures < len(analysis.pages[:SCREEN_MAX_PAGES]) else "phrases"
        if len(analysis.pages) > SCREEN_MAX_PAGES:
            analysis.notes.append(f"Pages after {SCREEN_MAX_PAGES} were screened with the phrase check only.")
    flagged = [p.page_no for p in analysis.pages if p.injection_score >= INJECTION_FLAG]
    analysis.summary["screening"] = {"by": analysis.screened_by, "flagged_pages": flagged}


async def confirm_language(analysis: Analysis) -> None:
    """Sarvam text-lid on a sample of the main text (catches e.g. Hindi written in Latin letters)."""
    from app.providers.registry import get_sarvam

    sarvam = get_sarvam()
    longest = max(analysis.pages, key=lambda p: len(p.text), default=None)
    if not sarvam.configured or longest is None or len(longest.text) < 200:
        return
    try:
        found = await sarvam.identify_language(longest.text[:1000])
    except Exception as exc:  # noqa: BLE001 — the script-based language stays
        logger.info("Sarvam text-lid unavailable: %s", exc)
        return
    code = found.get("language_code")
    if code:
        analysis.summary["language_checked_by"] = {"service": "sarvam text-lid", "language": code,
                                                   "script": found.get("script_code")}
