"""Text extraction for syllabus documents (PDF, DOCX, TXT), with content-type verification.

The file is identified by its bytes (magic numbers), never by its name or the browser's MIME type.
Every PDF page is checked on its own: pages without a text layer (scans, or text "flattened" into drawn
shapes by tools such as iLovePDF) are read with local OCR when available, and are always reported —
a syllabus is never silently parsed from only part of its pages.
"""

from __future__ import annotations

import io
import logging
import re
import zipfile
from collections import Counter
from dataclasses import dataclass, field

from app.curriculum import ocr, ocr_chain

logger = logging.getLogger("nexora.curriculum")

MAX_SYLLABUS_BYTES = 10 * 1024 * 1024
MAX_PDF_PAGES = 300
MAX_TEXT_CHARS = 200_000
MIN_PAGE_CHARS = 30

PAGE_NUMBER_RE = re.compile(
    r"^\s*(?:page\s*\d{1,4}(?:\s*(?:of|/)\s*\d{1,4})?|\d{1,4}\s*page|\d{1,4})\s*$", re.IGNORECASE
)


SECTION_WORDS = re.compile(
    r"objective|outcome|unit|module|textbook|reference|experiment|practical|resource|syllabus|ltpc|total"
)


class ExtractionError(ValueError):
    pass


@dataclass
class PageReport:
    page: int
    method: str  # text | ocr | unreadable | empty
    reason: str | None = None  # shapes | image | None
    confidence: float | None = None
    engine: str | None = None  # sarvam | tesseract | rapidocr (OCR pages only)
    language: str | None = None  # e.g. en-IN, ta-IN when the engine reports it

    def to_dict(self) -> dict:
        return {
            "page": self.page,
            "method": self.method,
            "reason": self.reason,
            "confidence": self.confidence,
            "engine": self.engine,
            "language": self.language,
        }


@dataclass
class ExtractedText:
    text: str
    kind: str  # pdf | docx | txt
    pages: int | None = None
    page_reports: list[PageReport] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def sniff(data: bytes) -> str:
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                if "word/document.xml" in zf.namelist():
                    return "docx"
        except zipfile.BadZipFile:
            pass
        raise ExtractionError("Only .docx Word files are supported (not other zip formats).")
    try:
        data[:4096].decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ExtractionError("Unsupported file type. Upload a PDF, DOCX or plain-text syllabus.") from exc
    return "txt"


def _why_no_text(page) -> str:
    """'image' when the page shows a picture (scan); 'shapes' when text was converted to drawn outlines."""
    try:
        resources = page.get("/Resources") or {}
        resources = resources.get_object() if hasattr(resources, "get_object") else resources
        xobjects = resources.get("/XObject")
        if xobjects:
            for ref in xobjects.get_object().values():
                if ref.get_object().get("/Subtype") == "/Image":
                    content = page.get_contents()
                    # A scan is one big picture with almost no drawing; a signature image on a vector page is not.
                    if content is None or len(content.get_data()) < 20_000:
                        return "image"
        content = page.get_contents()
        if content is not None and len(content.get_data()) > 2_000:
            return "shapes"
    except Exception:  # noqa: BLE001 — diagnostics must never break extraction
        pass
    return "image"


def _page_ranges(numbers: list[int]) -> str:
    spans, start, prev = [], None, None
    for n in sorted(numbers):
        if start is None:
            start = prev = n
        elif n == prev + 1:
            prev = n
        else:
            spans.append((start, prev))
            start = prev = n
    if start is not None:
        spans.append((start, prev))
    return ", ".join(f"{a}" if a == b else f"{a}–{b}" for a, b in spans)


def strip_running_lines(pages: list[str]) -> list[str]:
    """Remove page headers/footers: lines repeated at the top or bottom of several pages, and page numbers."""

    def key(line: str) -> str:
        return re.sub(r"[\d\W_]+", "", line.lower())

    edge_counts: Counter[str] = Counter()
    split = [[ln for ln in p.split("\n")] for p in pages]
    for lines in split:
        content = [ln for ln in lines if ln.strip()]
        for ln in set(key(x) for x in content[:3] + content[-3:]):
            if len(ln) >= 4:
                edge_counts[ln] += 1
    nonblank = sum(1 for p in pages if p.strip())
    # A running header/footer repeats on most pages; a section heading that merely starts two pages does not.
    repeated = {k for k, c in edge_counts.items() if c >= 2 and c >= 0.6 * nonblank and not SECTION_WORDS.search(k)}
    out = []
    for lines in split:
        content_idx = [i for i, ln in enumerate(lines) if ln.strip()]
        edges = set(content_idx[:3] + content_idx[-3:])
        kept = [
            ln for i, ln in enumerate(lines) if not (i in edges and (key(ln) in repeated or PAGE_NUMBER_RE.match(ln)))
        ]
        out.append("\n".join(kept))
    return out


def _pdf(data: bytes) -> ExtractedText:
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise ExtractionError("The PDF is password-protected.")
        if len(reader.pages) > MAX_PDF_PAGES:
            raise ExtractionError(f"The PDF has more than {MAX_PDF_PAGES} pages.")
        texts = [page.extract_text() or "" for page in reader.pages]
        reports = [PageReport(page=i + 1, method="text") for i in range(len(texts))]
        missing = [i for i, t in enumerate(texts) if len(t.strip()) < MIN_PAGE_CHARS]
        for i in missing:
            reports[i] = PageReport(page=i + 1, method="unreadable", reason=_why_no_text(reader.pages[i]))
    except PdfReadError as exc:
        raise ExtractionError("The PDF could not be read.") from exc

    warnings: list[str] = []
    if missing:
        pages, notes = ocr_chain.read_pages(data, [i + 1 for i in missing])
        warnings += notes
        for number, page in pages.items():
            texts[number - 1] = page.text
            reports[number - 1] = PageReport(
                page=number,
                method="ocr",
                reason=reports[number - 1].reason,
                confidence=round(page.confidence, 2) if page.confidence is not None else None,
                engine=page.engine,
                language=page.language,
            )
        if len(missing) > ocr.MAX_OCR_PAGES:
            warnings.append(f"Only the first {ocr.MAX_OCR_PAGES} pages without text were read with OCR.")
    ocr_pages = [r.page for r in reports if r.method == "ocr"]
    engines = sorted(
        {ocr_chain.ENGINE_LABELS.get(r.engine or "", r.engine or "") for r in reports if r.method == "ocr"}
    )
    unreadable = [r.page for r in reports if r.method == "unreadable"]
    if ocr_pages:
        warnings.append(
            f"Page(s) {_page_ranges(ocr_pages)} had no text layer and were read with OCR ({', '.join(engines)}) — "
            "check names, numbers "
            "and spellings carefully before saving."
        )
    if unreadable:
        reason = "the text is drawn as shapes or is a scanned picture"
        warnings.append(
            f"Page(s) {_page_ranges(unreadable)} could not be read ({reason}). Upload the original Word/PDF file, "
            "paste the text, or install OCR support."
        )
    text = "\n".join(strip_running_lines(texts))
    if len(text.strip()) < 40:
        raise ExtractionError(
            "No readable text was found in this PDF (scanned or flattened pages) and OCR is not available. "
            "Upload the original Word/PDF file or paste the syllabus text."
        )
    return ExtractedText(text=text, kind="pdf", pages=len(texts), page_reports=reports, warnings=warnings)


def _docx(data: bytes) -> ExtractedText:
    from docx import Document
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    document = Document(io.BytesIO(data))
    lines: list[str] = []

    def table_rows(table: Table) -> None:
        for row in table.rows:
            cells: list[str] = []
            for cell in row.cells:  # merged cells repeat; keep each text once, one line per row
                text = " ".join(cell.text.split())
                if text and (not cells or cells[-1] != text):
                    cells.append(text)
            lines.append(" ".join(cells))

    # Paragraphs and tables in the order they appear: many syllabi put the course header (code, title, L T P C)
    # in a table above the units — read after the paragraphs, the units lost their course (found 2026-12-06,
    # Anna University R2025 25CYC02).
    for element in document.element.body.iterchildren():
        tag = element.tag.rsplit("}", 1)[-1]
        if tag == "p":
            lines.append(Paragraph(element, document).text)
        elif tag == "tbl":
            table_rows(Table(element, document))
    return ExtractedText(text="\n".join(lines), kind="docx")


def extract_syllabus_text(data: bytes) -> ExtractedText:
    if not data:
        raise ExtractionError("The file is empty.")
    if len(data) > MAX_SYLLABUS_BYTES:
        raise ExtractionError("Syllabus files must be 10 MB or smaller.")
    kind = sniff(data)
    if kind == "pdf":
        result = _pdf(data)
    elif kind == "docx":
        result = _docx(data)
    else:
        result = ExtractedText(text=data.decode("utf-8", errors="replace"), kind="txt")
    result.text = result.text[:MAX_TEXT_CHARS]
    return result
