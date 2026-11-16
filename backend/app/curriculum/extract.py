"""Text extraction for syllabus documents (PDF, DOCX, TXT), with content-type verification.

The file is identified by its bytes (magic numbers), never by its name or the browser's MIME type.
"""

from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass

MAX_SYLLABUS_BYTES = 10 * 1024 * 1024
MAX_PDF_PAGES = 300
MAX_TEXT_CHARS = 200_000


class ExtractionError(ValueError):
    pass


@dataclass
class ExtractedText:
    text: str
    kind: str  # pdf | docx | txt
    pages: int | None = None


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


def _pdf(data: bytes) -> ExtractedText:
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise ExtractionError("The PDF is password-protected.")
        if len(reader.pages) > MAX_PDF_PAGES:
            raise ExtractionError(f"The PDF has more than {MAX_PDF_PAGES} pages.")
        pages = [page.extract_text() or "" for page in reader.pages]
    except PdfReadError as exc:
        raise ExtractionError("The PDF could not be read.") from exc
    text = "\n".join(pages)
    if len(text.strip()) < 40:
        raise ExtractionError("No text layer found — this looks like a scanned PDF. OCR support arrives in 09R.")
    return ExtractedText(text=text, kind="pdf", pages=len(pages))


def _docx(data: bytes) -> ExtractedText:
    from docx import Document

    document = Document(io.BytesIO(data))
    lines = [p.text for p in document.paragraphs]
    for table in document.tables:
        for row in table.rows:
            lines.append(" ".join(cell.text.strip() for cell in row.cells if cell.text.strip()))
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
