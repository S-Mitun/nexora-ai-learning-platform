"""Upload validation for learning materials: identify by bytes, count pages, hash, sanitise names."""

from __future__ import annotations

import hashlib
import io
import re
import unicodedata
import zipfile
from dataclasses import dataclass
from pathlib import PurePath

MAX_MATERIAL_BYTES = 50 * 1024 * 1024
OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"

MIME = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "doc": "application/msword",
    "ppt": "application/vnd.ms-powerpoint",
    "txt": "text/plain",
}
IMAGE_MIME = {"png": "image/png", "jpeg": "image/jpeg", "webp": "image/webp"}


class MaterialRejected(ValueError):
    pass


@dataclass
class InspectedFile:
    kind: str  # pdf | docx | pptx | doc | ppt | image | txt
    mime: str
    extension: str
    sha256: str
    size: int
    page_count: int | None
    needs_conversion: bool = False


def safe_filename(name: str, extension: str) -> str:
    """ASCII-only, no paths, bounded length, guaranteed extension (storage keys must be safe)."""
    stem = PurePath(name.replace("\\", "/")).name
    stem = unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode()
    stem = re.sub(r"\.[A-Za-z0-9]{1,5}$", "", stem)
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-")[:100] or "material"
    return f"{stem}.{extension}"


def default_title(filename: str) -> str:
    stem = re.sub(r"\.[A-Za-z0-9]{1,5}$", "", PurePath(filename.replace("\\", "/")).name)
    stem = re.sub(r"[_\-]+", " ", stem).strip()
    return (stem or "Untitled material")[:200]


def _zip_kind(data: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = set(zf.namelist())
    except zipfile.BadZipFile as exc:
        raise MaterialRejected("The file looks like a damaged Office document.") from exc
    if "word/document.xml" in names:
        return "docx"
    if "ppt/presentation.xml" in names:
        return "pptx"
    raise MaterialRejected("Only Word (.docx) and PowerPoint (.pptx) Office files are supported.")


def _pdf_pages(data: bytes) -> int:
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise MaterialRejected("The PDF is password-protected. Remove the password and upload it again.")
        return len(reader.pages)
    except PdfReadError as exc:
        raise MaterialRejected("The PDF could not be read — it may be damaged.") from exc


def _pptx_slides(data: bytes) -> int:
    from pptx import Presentation

    try:
        return len(Presentation(io.BytesIO(data)).slides)
    except Exception as exc:  # noqa: BLE001 - python-pptx raises several types
        raise MaterialRejected("The PowerPoint file could not be read.") from exc


def inspect_upload(data: bytes, filename: str) -> InspectedFile:
    if not data:
        raise MaterialRejected("The file is empty.")
    if len(data) > MAX_MATERIAL_BYTES:
        raise MaterialRejected("Files must be 50 MB or smaller.")
    digest = hashlib.sha256(data).hexdigest()
    ext_hint = PurePath(filename.lower()).suffix.lstrip(".")

    if data.startswith(b"%PDF-"):
        return InspectedFile("pdf", MIME["pdf"], "pdf", digest, len(data), _pdf_pages(data))
    if data.startswith(b"PK\x03\x04"):
        kind = _zip_kind(data)
        pages = _pptx_slides(data) if kind == "pptx" else None
        return InspectedFile(kind, MIME[kind], kind, digest, len(data), pages)
    if data.startswith(OLE_MAGIC):
        if ext_hint not in ("doc", "ppt"):
            raise MaterialRejected("Unsupported legacy Office file. Save it as .docx/.pptx or PDF.")
        return InspectedFile(ext_hint, MIME[ext_hint], ext_hint, digest, len(data), None, needs_conversion=True)
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return InspectedFile("image", IMAGE_MIME["png"], "png", digest, len(data), 1)
    if data.startswith(b"\xff\xd8\xff"):
        return InspectedFile("image", IMAGE_MIME["jpeg"], "jpg", digest, len(data), 1)
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return InspectedFile("image", IMAGE_MIME["webp"], "webp", digest, len(data), 1)
    if ext_hint in ("txt", "md"):
        try:
            data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise MaterialRejected("Text files must be UTF-8 encoded.") from exc
        return InspectedFile("txt", MIME["txt"], "txt", digest, len(data), None)
    raise MaterialRejected("Unsupported file type. Upload PDF, DOCX, PPTX, PNG/JPG/WEBP images or text files.")
