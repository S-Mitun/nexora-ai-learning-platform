"""OCR for PDF pages without a text layer, using the best available engine for each page.

Order comes from OCR_PROVIDER_ORDER (default sarvam,tesseract,rapidocr):
* sarvam    — Sarvam Vision document AI: best for Tamil/Telugu/English layouts, keeps reading order, drops page
              furniture and image descriptions (cloud; needs SARVAM_API_KEY; ≤ 20 pages per job)
* tesseract — local, offline, eng+tam+tel (needs TESSERACT_CMD)
* rapidocr  — local, offline, English-oriented last resort (pypdfium2 + RapidOCR)

A page that one engine cannot read is handed to the next; nothing is guessed when all fail.
Runs synchronously (extraction already happens in a worker thread), so async providers are driven with asyncio.run.
"""

from __future__ import annotations

import asyncio
import io
import logging
from dataclasses import dataclass

from app.core.config import get_settings
from app.curriculum import ocr as rapid
from app.providers.registry import get_sarvam, get_tesseract

logger = logging.getLogger("nexora.ocr")

SARVAM_PAGES_PER_JOB = 20
ENGINE_LABELS = {"sarvam": "Sarvam Vision", "tesseract": "Tesseract", "rapidocr": "local OCR"}


@dataclass
class PageText:
    text: str
    engine: str
    confidence: float | None = None
    language: str | None = None


def _sub_pdf(data: bytes, pages: list[int]) -> bytes:
    from pypdf import PdfReader, PdfWriter

    reader, writer = PdfReader(io.BytesIO(data)), PdfWriter()
    for number in pages:
        writer.add_page(reader.pages[number - 1])
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _sarvam(data: bytes, pages: list[int]) -> dict[int, PageText]:
    client = get_sarvam()
    if not client.configured:
        return {}
    found: dict[int, PageText] = {}
    for start in range(0, len(pages), SARVAM_PAGES_PER_JOB):
        batch = pages[start : start + SARVAM_PAGES_PER_JOB]
        result = asyncio.run(client.parse_document(_sub_pdf(data, batch), filename="pages.pdf", language="en-IN"))
        for page in result.pages:
            if 1 <= page.page <= len(batch) and page.text.strip():
                found[batch[page.page - 1]] = PageText(page.text, "sarvam", None, page.language)
    return found


def _render_png(data: bytes, number: int, scale: float = 3.0) -> bytes:
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(io.BytesIO(data))
    try:
        image = pdf[number - 1].render(scale=scale).to_pil().convert("L")
    finally:
        pdf.close()
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def _tesseract(data: bytes, pages: list[int]) -> dict[int, PageText]:
    engine = get_tesseract()
    if not engine.configured:
        return {}
    found: dict[int, PageText] = {}
    for number in pages:
        result = engine.read(_render_png(data, number))
        if result.text.strip():
            found[number] = PageText(result.text, "tesseract", result.confidence)
    return found


def _rapidocr(data: bytes, pages: list[int]) -> dict[int, PageText]:
    if not rapid.ocr_available():
        return {}
    return {n: PageText(p.text, "rapidocr", p.confidence) for n, p in rapid.ocr_pdf_pages(data, pages).items()}


ENGINES = {"sarvam": _sarvam, "tesseract": _tesseract, "rapidocr": _rapidocr}


def read_pages(data: bytes, pages: list[int]) -> tuple[dict[int, PageText], list[str]]:
    """Text for as many of `pages` (1-based) as the configured engines can read, plus notes for the student."""
    order = [e.strip() for e in get_settings().OCR_PROVIDER_ORDER.split(",") if e.strip() in ENGINES]
    remaining = list(pages[: rapid.MAX_OCR_PAGES])
    found: dict[int, PageText] = {}
    notes: list[str] = []
    for name in order:
        if not remaining:
            break
        try:
            got = ENGINES[name](data, remaining)
        except Exception as exc:  # noqa: BLE001 — try the next engine, but tell the student why
            logger.warning("OCR engine %s failed: %s", name, exc)
            notes.append(
                f"{ENGINE_LABELS[name]} could not read these pages ({str(exc)[:120]}); another reader was used."
            )
            continue
        found.update(got)
        remaining = [p for p in remaining if p not in found]
    return found, notes
