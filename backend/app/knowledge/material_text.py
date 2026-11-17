"""Text of every page / slide of a material version — the evidence topic articles and the topic Q&A cite.

* PDF   — text layer per page; pages without one go through the OCR chain (Sarvam Vision → Tesseract → RapidOCR)
* PPTX  — each slide's text frames, tables and speaker notes (one "page" per slide)
* DOCX  — paragraphs grouped into ~2500-character sections (Word has no fixed pages)
* image — OCR chain (Sarvam Vision for images; Tesseract fallback)
* TXT   — ~2500-character sections

Stored once per version in `material_pages` (RLS-owned). Extraction is synchronous and CPU/network-bound, so callers
run it in a worker thread. Old .doc/.ppt files need conversion first and are skipped with a clear reason.
"""

from __future__ import annotations

import asyncio
import io
import logging
import re
from dataclasses import dataclass

logger = logging.getLogger("nexora.knowledge")

SECTION_CHARS = 2500
MAX_PAGES = 400


@dataclass
class PageText:
    page_no: int
    text: str
    method: str  # text | ocr | slide | paragraphs
    engine: str | None = None
    language: str | None = None


def _clean(text: str) -> str:
    text = text.replace("\x00", "").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()[:60000]


def _sections(text: str) -> list[str]:
    out, current = [], ""
    for para in re.split(r"\n\s*\n|\n", text):
        para = para.strip()
        if not para:
            continue
        if current and len(current) + len(para) + 1 > SECTION_CHARS:
            out.append(current)
            current = ""
        current = f"{current}\n{para}" if current else para
    if current:
        out.append(current)
    return out


def _pdf(data: bytes) -> list[PageText]:
    from pypdf import PdfReader

    from app.curriculum import ocr_chain

    reader = PdfReader(io.BytesIO(data))
    pages = [PageText(i + 1, _clean(p.extract_text() or ""), "text") for i, p in enumerate(reader.pages[:MAX_PAGES])]
    missing = [p.page_no for p in pages if len(p.text) < 30]
    if missing:
        found, _ = ocr_chain.read_pages(data, missing)
        for number, page in found.items():
            pages[number - 1] = PageText(number, _clean(page.text), "ocr", page.engine, page.language)
    return [p for p in pages if p.text]


def _pptx(data: bytes) -> list[PageText]:
    from pptx import Presentation

    deck = Presentation(io.BytesIO(data))
    out = []
    for number, slide in enumerate(deck.slides, start=1):
        parts: list[str] = []
        for shape in slide.shapes:
            if getattr(shape, "has_text_frame", False) and shape.text_frame.text.strip():
                parts.append(shape.text_frame.text)
            if getattr(shape, "has_table", False):
                for row in shape.table.rows:
                    parts.append(" | ".join(cell.text.strip() for cell in row.cells))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame.text.strip():
            parts.append("Notes: " + slide.notes_slide.notes_text_frame.text)
        text = _clean("\n".join(parts))
        if text:
            out.append(PageText(number, text, "slide"))
    return out


def _docx(data: bytes) -> list[PageText]:
    from docx import Document

    doc = Document(io.BytesIO(data))
    lines = [p.text for p in doc.paragraphs if p.text.strip()]
    for table in doc.tables:
        for row in table.rows:
            lines.append(" | ".join(c.text.strip() for c in row.cells if c.text.strip()))
    return [PageText(i + 1, _clean(s), "paragraphs") for i, s in enumerate(_sections("\n".join(lines)))]


def _image(data: bytes, mime: str) -> list[PageText]:
    from app.providers.registry import get_sarvam, get_tesseract

    sarvam = get_sarvam()
    if sarvam.configured:
        try:
            ext = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "png")
            result = asyncio.run(sarvam.parse_document(data, filename=f"image.{ext}", language="en-IN"))
            text = _clean("\n".join(p.text for p in result.pages))
            if text:
                return [PageText(1, text, "ocr", "sarvam", result.pages[0].language if result.pages else None)]
        except Exception as exc:  # noqa: BLE001 — fall back to offline OCR
            logger.warning("Sarvam image OCR failed: %s", exc)
    tesseract = get_tesseract()
    if tesseract.configured:
        result = tesseract.read(data)
        if result.text.strip():
            return [PageText(1, _clean(result.text), "ocr", "tesseract")]
    return []


def extract_pages(data: bytes, kind: str, mime: str = "") -> list[PageText]:
    """Page/slide texts for a material file (empty list when nothing readable was found)."""
    if kind == "pdf":
        return _pdf(data)
    if kind == "pptx":
        return _pptx(data)
    if kind == "docx":
        return _docx(data)
    if kind == "image":
        return _image(data, mime)
    if kind == "txt":
        text = data.decode("utf-8", errors="replace")
        return [PageText(i + 1, _clean(s), "paragraphs") for i, s in enumerate(_sections(text))]
    return []  # legacy .doc/.ppt need conversion (LibreOffice, optional)
