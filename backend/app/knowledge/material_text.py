"""Text of every page / slide of a material version — the evidence topic articles and the topic Q&A cite.
Built from the 09R layout reader (`app.documents.layout`), so there is one way of reading files.

* PDF   — text layer per page; pages without one go through the OCR chain (Sarvam Vision → Tesseract → RapidOCR)
* PPTX  — each slide's text frames, tables and speaker notes (one "page" per slide)
* DOCX  — paragraphs grouped into ~2500-character sections (Word has no fixed pages)
* image — OCR chain (Sarvam Vision for images; Tesseract fallback)
* TXT   — ~2500-character sections

Stored once per version in `material_pages` (RLS-owned). Extraction is synchronous and CPU/network-bound, so callers
run it in a worker thread. Old .doc/.ppt files need conversion first and are skipped with a clear reason.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.documents import layout

SECTION_CHARS = layout.SECTION_CHARS
MAX_PAGES = layout.MAX_PAGES


@dataclass
class PageText:
    page_no: int
    text: str
    method: str  # text | ocr | slide | paragraphs
    engine: str | None = None
    language: str | None = None


def extract_pages(data: bytes, kind: str, mime: str = "") -> list[PageText]:
    """Page/slide texts for a material file (empty list when nothing readable was found)."""
    lay = layout.extract(data, kind, mime)
    out = []
    for p in lay.pages:
        text = lay.page_text(p.page_no)
        if text:
            out.append(PageText(p.page_no, text, p.method, p.engine, p.language))
    return out
