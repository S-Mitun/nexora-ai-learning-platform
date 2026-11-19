"""Layout: turn a file into ordered *elements* (heading, paragraph, list item, table, figure, notes) per page/slide.

* PDF   — pypdfium2 text lines with their boxes and font sizes. Body size = the most common size; clearly larger
          short lines (or numbered lines like "2.3 Search") are headings, ranked into levels by size. Lines repeated
          at the top/bottom of many pages (running headers, footers, page numbers) are dropped as page furniture.
          Pages without a text layer go through the OCR chain (Sarvam Vision → Tesseract → RapidOCR).
* PPTX  — slide title = heading; text boxes (bullets = list items), tables, pictures and speaker notes, in reading
          order (top → bottom, left → right), with each shape's box. Pictures are read by OCR (Tesseract, offline):
          lecture slides often carry their diagrams and tables as images. Logos repeated on many slides are skipped.
* DOCX  — Word heading styles, list paragraphs, tables and the text inside pictures, in document order; grouped into
          ~2500-character sections (Word has no fixed pages), starting a new section at a heading where possible.
* TXT / image — the same text rules ('#' headings, bullets, numbered lines, blank-line paragraphs).

Boxes are fractions of the page (0–1, origin top-left) so the preview can highlight them at any zoom.
Everything is synchronous and CPU-bound: callers run it in a worker thread.
"""

from __future__ import annotations

import io
import re
from collections import Counter
from dataclasses import dataclass, field

MAX_PAGES = 400
SECTION_CHARS = 2500
MAX_ELEMENT_CHARS = 8000
PICTURE_MIN_AREA = 0.02  # pictures smaller than 2% of the slide (icons, bullets) are not read
PICTURE_MIN_PIXELS = 120 * 60
PICTURE_REPEATED = 3  # a picture on this many slides is a logo/background: not content
PICTURE_MIN_CONFIDENCE = 0.55
PICTURE_MAX = 120  # pictures read per file
BULLET = re.compile(r"^\s*(?:[•●▪◦‣∙·\-–—*]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s+")
NUMBERED_HEADING = re.compile(r"^(\d+(?:\.\d+){0,3})\.?\s+[A-Z][^.!?]{2,90}$")


@dataclass
class Element:
    page_no: int
    kind: str  # heading | paragraph | list_item | table | figure | notes
    text: str
    heading_level: int | None = None
    bbox: list[float] | None = None
    section_path: list[str] = field(default_factory=list)
    seq: int = 0


@dataclass
class Page:
    page_no: int
    method: str  # text | ocr | slide | paragraphs
    engine: str | None = None
    language: str | None = None
    ocr_confidence: float | None = None


@dataclass
class OutlineItem:
    title: str
    level: int
    page: int


@dataclass
class Layout:
    pages: list[Page]
    elements: list[Element]
    outline: list[OutlineItem]
    outline_source: str  # bookmarks | headings | slide titles | none
    furniture_removed: int = 0
    notes: list[str] = field(default_factory=list)

    def page_text(self, page_no: int) -> str:
        return "\n".join(e.text for e in self.elements if e.page_no == page_no)[:60000]


def _clip(text: str) -> str:
    # \v (vertical tab) is PowerPoint's soft line break inside a title or bullet
    text = re.sub(r"[ \t\v]+", " ", text.replace("\x00", "").replace("\r", "\n"))
    return re.sub(r"\n{3,}", "\n\n", text).strip()[:MAX_ELEMENT_CHARS]


def _box(left: float, top: float, right: float, bottom: float) -> list[float]:
    return [round(max(0.0, min(1.0, v)), 4) for v in (left, top, right, bottom)]


def _union(a: list[float] | None, b: list[float] | None) -> list[float] | None:
    if a is None or b is None:
        return a or b
    return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]


# ------------------------------------------------------------------------------------------------------------- text
def text_elements(text: str, page_no: int) -> list[Element]:
    """Elements from plain text (OCR output, TXT files): '#' / short title lines → headings, bullets → list items."""
    out: list[Element] = []
    para: list[str] = []

    def flush() -> None:
        if para:
            out.append(Element(page_no, "paragraph", _clip(" ".join(para))))
            para.clear()

    lines = [ln.rstrip() for ln in text.replace("\r", "").split("\n")]
    for i, raw in enumerate(lines):
        line = raw.strip()
        if not line:
            flush()
            continue
        md = re.match(r"^(#{1,4})\s+(.+)$", line)
        nxt = next((ln.strip() for ln in lines[i + 1 :] if ln.strip()), "")
        if md:
            flush()
            out.append(Element(page_no, "heading", _clip(md.group(2)), len(md.group(1))))
        elif NUMBERED_HEADING.match(line) and len(line.split()) <= 10:
            flush()
            out.append(Element(page_no, "heading", _clip(line), min(1 + line.split()[0].count("."), 4)))
        elif BULLET.match(line):
            flush()
            out.append(Element(page_no, "list_item", _clip(BULLET.sub("", line, count=1))))
        elif (
            len(line.split()) <= 8
            and not para
            and not line.endswith((".", ",", ";", ":"))
            and (line.isupper() or line.istitle())
            and len(nxt.split()) > 8
        ):
            out.append(Element(page_no, "heading", _clip(line.title() if line.isupper() else line), 2))
        elif out and out[-1].kind == "list_item" and not para and (raw.startswith((" ", "\t")) or line[0].islower()):
            out[-1].text = _clip(f"{out[-1].text} {line}")  # a wrapped bullet (indented, or OCR: starts lowercase)
        else:
            para.append(line)
    flush()
    return out


def _sectioned(elements: list[Element], method: str) -> tuple[list[Page], list[Element]]:
    """Group a flowing document into ~SECTION_CHARS 'pages', preferring to start a new one at a heading."""
    page, size = 1, 0
    for e in elements:
        starts_new = size + len(e.text) > SECTION_CHARS or (e.kind == "heading" and size >= SECTION_CHARS * 0.35)
        if size and starts_new:
            page, size = page + 1, 0
        e.page_no = page
        size += len(e.text) + 1
    return [Page(n, method) for n in range(1, page + 1)] if elements else [], elements


# ------------------------------------------------------------------------------------------------------------- PDF
@dataclass
class _Line:
    page: int
    text: str
    size: float
    left: float
    top: float
    right: float
    bottom: float
    width: float
    height: float


def _pdf_lines(data: bytes) -> tuple[list[list[_Line]], int]:
    import pypdfium2 as pdfium
    import pypdfium2.raw as pdfium_c

    pdf = pdfium.PdfDocument(data)
    pages: list[list[_Line]] = []
    try:
        total = len(pdf)
        for number in range(min(total, MAX_PAGES)):
            page = pdf[number]
            width, height = page.get_size()
            tp = page.get_textpage()
            lines: list[_Line] = []
            for i in range(tp.count_rects()):
                left, bottom, right, top = tp.get_rect(i)
                text = tp.get_text_bounded(left, bottom, right, top).replace("\r", " ").replace("\n", " ").strip()
                if not text:
                    continue
                idx = tp.get_index((left + right) / 2, (bottom + top) / 2, 4, 4)
                size = float(pdfium_c.FPDFText_GetFontSize(tp.raw, idx)) if idx is not None and idx >= 0 else 0.0
                size = size or round(top - bottom, 1)
                prev = lines[-1] if lines else None
                if prev and abs(prev.top - top) < max(2.0, 0.3 * (top - bottom)) and left >= prev.right - 2:
                    prev.text = f"{prev.text} {text}"
                    prev.right, prev.bottom = max(prev.right, right), min(prev.bottom, bottom)
                    prev.size = max(prev.size, size)
                else:
                    lines.append(_Line(number + 1, text, round(size, 1), left, top, right, bottom, width, height))
            tp.close()
            pages.append(lines)
    finally:
        pdf.close()
    return pages, total


def _furniture(pages: list[list[_Line]], body: float) -> set[tuple[int, int]]:
    """(page, line index) of running headers/footers/page numbers: text in the top/bottom 8% of the page that repeats
    on many pages *and is not larger than body text* (a chapter title repeated on every slide is content, not
    furniture), plus bare page numbers."""
    band = lambda ln: ln.top > ln.height * 0.92 or ln.bottom < ln.height * 0.08  # noqa: E731
    norm = lambda s: re.sub(r"\d+", "#", s.lower()).strip()  # noqa: E731
    small = lambda ln: ln.size < body * 1.18  # noqa: E731
    counts = Counter(norm(ln.text) for lines in pages for ln in lines if band(ln) and small(ln))
    threshold = max(3, int(len(pages) * 0.4))
    page_number = re.compile(r"(page\s*)?\d{1,4}(\s*(/|of)\s*\d+)?")
    drop = set()
    for p, lines in enumerate(pages):
        for i, ln in enumerate(lines):
            if band(ln) and small(ln) and (
                counts[norm(ln.text)] >= threshold or page_number.fullmatch(ln.text.strip().lower())
            ):
                drop.add((p, i))
    return drop


def _pdf(data: bytes) -> Layout:
    from app.curriculum import ocr_chain

    line_pages, total = _pdf_lines(data)
    sizes = Counter()
    for lines in line_pages:
        for ln in lines:
            sizes[ln.size] += len(ln.text)
    body = sizes.most_common(1)[0][0] if sizes else 11.0
    drop = _furniture(line_pages, body)
    heading_sizes = sorted({ln.size for lines in line_pages for ln in lines if ln.size >= body * 1.18}, reverse=True)
    rank = {s: min(i + 1, 4) for i, s in enumerate(heading_sizes)}

    pages: list[Page] = []
    elements: list[Element] = []
    missing: list[int] = []
    for p, lines in enumerate(line_pages):
        kept = [ln for i, ln in enumerate(lines) if (p, i) not in drop]
        if sum(len(ln.text) for ln in kept) < 30:
            missing.append(p + 1)
            continue
        pages.append(Page(p + 1, "text"))
        current: Element | None = None
        prev: _Line | None = None
        for ln in kept:
            box = _box(ln.left / ln.width, 1 - ln.top / ln.height, ln.right / ln.width, 1 - ln.bottom / ln.height)
            words = len(ln.text.split())
            is_heading = (ln.size in rank and words <= 16 and not (ln.text.endswith(".") and words > 8)) or (
                NUMBERED_HEADING.match(ln.text) and words <= 10 and ln.size >= body * 0.95
            )
            if is_heading:
                level = rank.get(ln.size) or min(1 + ln.text.split()[0].count("."), 4)
                if current is not None and current.kind == "heading" and prev is not None and prev.size == ln.size \
                        and prev.top - ln.top < ln.size * 1.8:
                    current.text = _clip(f"{current.text} {ln.text}")  # a heading wrapped over two lines
                    current.bbox = _union(current.bbox, box)
                else:
                    current = Element(p + 1, "heading", _clip(ln.text), level, box)
                    elements.append(current)
            elif BULLET.match(ln.text):
                current = Element(p + 1, "list_item", _clip(BULLET.sub("", ln.text, count=1)), None, box)
                elements.append(current)
            else:
                gap = (prev.bottom - ln.top) if prev is not None else 0
                continues = (
                    current is not None
                    and current.kind in ("paragraph", "list_item")
                    and prev is not None
                    and gap < max(ln.top - ln.bottom, ln.size) * 0.9
                    and not (current.kind == "list_item" and ln.left < (current.bbox or [0])[0] * ln.width - 4)
                )
                if continues:
                    current.text = _clip(f"{current.text} {ln.text}")
                    current.bbox = _union(current.bbox, box)
                else:
                    current = Element(p + 1, "paragraph", _clip(ln.text), None, box)
                    elements.append(current)
            prev = ln

    notes: list[str] = []
    if missing:
        found, notes = ocr_chain.read_pages(data, missing)
        for number in missing:
            got = found.get(number)
            if got and got.text.strip():
                pages.append(Page(number, "ocr", got.engine, got.language, got.confidence))
                elements.extend(text_elements(got.text, number))
        unread = [n for n in missing if n not in found]
        if unread:
            notes.append(f"{len(unread)} page(s) had no readable text, even with OCR (e.g. pictures only).")
    if total > MAX_PAGES:
        notes.append(f"Only the first {MAX_PAGES} of {total} pages were read.")
    pages.sort(key=lambda pg: pg.page_no)
    elements.sort(key=lambda e: e.page_no)  # stable: keeps reading order inside each page

    outline, source = _pdf_bookmarks(data), "bookmarks"
    if len(outline) < 3:
        outline, source = _outline_from_headings(elements), "headings"
    return Layout(pages, elements, outline, source if outline else "none", len(drop), notes)


def _pdf_bookmarks(data: bytes) -> list[OutlineItem]:
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        out: list[OutlineItem] = []

        def walk(items: list, level: int) -> None:
            for item in items:
                if isinstance(item, list):
                    walk(item, level + 1)
                    continue
                try:
                    page = reader.get_destination_page_number(item) + 1
                except Exception:  # noqa: BLE001 — a broken bookmark is skipped
                    continue
                title = str(getattr(item, "title", "") or "").strip()
                if title and len(out) < 300:
                    out.append(OutlineItem(title[:200], min(level, 4), page))

        walk(reader.outline, 1)
        return out
    except Exception:  # noqa: BLE001 — no or unreadable bookmarks: headings are used instead
        return []


def _outline_from_headings(elements: list[Element]) -> list[OutlineItem]:
    return [OutlineItem(e.text[:200], e.heading_level or 1, e.page_no) for e in elements
            if e.kind == "heading" and (e.heading_level or 1) <= 3][:300]


# ------------------------------------------------------------------------------------------------- text in pictures
def _picture_png(blob: bytes) -> bytes | None:
    """Greyscale PNG sized for OCR (small pictures enlarged), or None when it is not a readable raster picture."""
    from PIL import Image

    try:
        image = Image.open(io.BytesIO(blob))
        image.load()
    except Exception:  # noqa: BLE001 — WMF/EMF/SVG or damaged pictures are skipped
        return None
    if image.width * image.height < PICTURE_MIN_PIXELS:
        return None
    if image.mode in ("RGBA", "LA", "P"):
        image = image.convert("RGBA")
        canvas = Image.new("RGBA", image.size, (255, 255, 255, 255))
        canvas.alpha_composite(image)
        image = canvas
    image = image.convert("L")
    if image.width < 1400:
        factor = min(3.0, 1400 / image.width)
        image = image.resize((int(image.width * factor), int(image.height * factor)), Image.LANCZOS)
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def _script(ch: str) -> str:
    code = ord(ch)
    if 0x0B80 <= code <= 0x0BFF:
        return "tamil"
    if 0x0C00 <= code <= 0x0C7F:
        return "telugu"
    if 0x0900 <= code <= 0x097F:
        return "devanagari"
    return "latin" if ch.isascii() else "other"


def _clean_ocr(text: str) -> str:
    """Keep word-like text in the picture's main script. OCR of logos, icons and arrows produces stray symbols and,
    with several languages enabled, letters of another script; those are dropped."""
    letters = Counter(_script(ch) for ch in text if ch.isalpha())
    main = letters.most_common(1)[0][0] if letters else "latin"
    keep = []
    for line in text.splitlines():
        words = []
        for w in line.split():
            alpha = [ch for ch in w if ch.isalpha()]
            if len(alpha) >= 2 and sum(_script(ch) == main for ch in alpha) >= 0.8 * len(alpha):
                words.append(w)
            elif w.isdigit() or (len(alpha) == 1 and _script(alpha[0]) == main and len(w) <= 3):
                words.append(w)  # numbers, "a", "I", "(1)"
        if sum(ch.isalpha() for w in words for ch in w) >= 3:
            keep.append(" ".join(words))
    return "\n".join(keep)


def _alt_text(shape) -> str:
    """The picture's description — unless PowerPoint stored the original file path/name there (common in old decks)."""
    alt = shape._element.xpath("./p:nvPicPr/p:cNvPr/@descr")
    label = (alt[0] if alt else "").strip()
    if re.search(r"^[A-Za-z]:\\|^/|\\|\.(jpe?g|png|gif|bmp|tiff?|emf|wmf|svg)$", label, re.IGNORECASE):
        return ""
    return label


def read_pictures(blobs: dict[str, bytes]) -> dict[str, tuple[str, float]]:
    """OCR of each picture (by its hash) with Tesseract, a few at a time; only confident, word-like text is kept."""
    from concurrent.futures import ThreadPoolExecutor

    from app.providers.registry import get_tesseract

    engine = get_tesseract()
    if not engine.configured or not blobs:
        return {}

    def one(item: tuple[str, bytes]) -> tuple[str, tuple[str, float] | None]:
        key, blob = item
        png = _picture_png(blob)
        if png is None:
            return key, None
        try:
            result = engine.read(png)
        except Exception:  # noqa: BLE001 — one unreadable picture never stops reading the file
            return key, None
        text = _clean_ocr(result.text)
        confidence = result.confidence or 0.0
        if len(text) < 12 or confidence < PICTURE_MIN_CONFIDENCE:
            return key, None
        return key, (text, confidence)

    with ThreadPoolExecutor(max_workers=4) as pool:
        found = dict(pool.map(one, list(blobs.items())[:PICTURE_MAX]))
    return {k: v for k, v in found.items() if v}


# ------------------------------------------------------------------------------------------------------------- PPTX
def _pptx(data: bytes) -> Layout:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE, PP_PLACEHOLDER

    deck = Presentation(io.BytesIO(data))
    sw, sh = float(deck.slide_width or 1), float(deck.slide_height or 1)
    pages: list[Page] = []
    elements: list[Element] = []
    outline: list[OutlineItem] = []

    def shapes(container) -> list:
        out = []
        for s in container:
            if s.shape_type == MSO_SHAPE_TYPE.GROUP:
                out.extend(shapes(s.shapes))
            else:
                out.append(s)
        return out

    import hashlib

    def picture(shape) -> tuple[str, bytes] | None:
        try:
            blob = shape.image.blob
        except Exception:  # noqa: BLE001 — not a picture (or a linked one that is not in the file)
            return None
        return hashlib.sha1(blob).hexdigest(), blob  # noqa: S324 — a fingerprint, not security

    slide_shapes = [sorted(shapes(slide.shapes), key=lambda s: (round((s.top or 0) / sh * 20), s.left or 0))
                    for slide in deck.slides]
    seen: Counter[str] = Counter()
    blobs: dict[str, bytes] = {}
    for ordered in slide_shapes:
        here = set()
        for shape in ordered:
            area = ((shape.width or 0) * (shape.height or 0)) / (sw * sh)
            got = picture(shape) if area >= PICTURE_MIN_AREA else None
            if got:
                here.add(got[0])
                blobs[got[0]] = got[1]
        seen.update(here)
    texts = read_pictures({k: b for k, b in blobs.items() if seen[k] < PICTURE_REPEATED})

    for number, (slide, ordered) in enumerate(zip(deck.slides, slide_shapes, strict=True), start=1):
        items: list[Element] = []
        read_by_ocr: list[float] = []
        for shape in ordered:
            box = None
            if shape.width and shape.height:
                box = _box((shape.left or 0) / sw, (shape.top or 0) / sh, ((shape.left or 0) + shape.width) / sw,
                           ((shape.top or 0) + shape.height) / sh)
            is_title = getattr(shape, "is_placeholder", False) and shape.placeholder_format.type in (
                PP_PLACEHOLDER.TITLE, PP_PLACEHOLDER.CENTER_TITLE)
            if getattr(shape, "has_text_frame", False) and shape.text_frame.text.strip():
                if is_title:
                    items.insert(0, Element(number, "heading", _clip(shape.text_frame.text), 1, box))
                    continue
                paras = [p for p in shape.text_frame.paragraphs if "".join(r.text for r in p.runs).strip()]
                many = len(paras) > 1
                for p in paras:
                    text = p.text  # keeps soft line breaks between runs (joining runs glued words together)
                    kind = "list_item" if many or p.level > 0 or BULLET.match(text) else "paragraph"
                    items.append(Element(number, kind, _clip(BULLET.sub("", text, count=1)), None, box))
            elif getattr(shape, "has_table", False):
                rows = [" | ".join(c.text.strip() for c in row.cells) for row in shape.table.rows]
                items.append(Element(number, "table", _clip("\n".join(rows)), None, box))
            else:
                got = picture(shape)
                if got is None:
                    continue
                label = _alt_text(shape)
                ocr = texts.get(got[0])
                if ocr:
                    read_by_ocr.append(ocr[1])
                    lead = f"Picture ({label}): " if label else "Picture text: "
                    items.append(Element(number, "figure", _clip(lead + ocr[0]), None, box))
                elif label:
                    items.append(Element(number, "figure", _clip(f"Picture: {label}"), None, box))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame.text.strip():
            items.append(Element(number, "notes", _clip("Notes: " + slide.notes_slide.notes_text_frame.text)))
        if items:
            conf = sum(read_by_ocr) / len(read_by_ocr) if read_by_ocr else None
            pages.append(Page(number, "slide", "tesseract" if read_by_ocr else None, None, conf))
            elements.extend(items)
            title = next((e.text for e in items if e.kind == "heading"), None)
            if title:
                outline.append(OutlineItem(title[:200], 1, number))
    return Layout(pages, elements, outline, "slide titles" if outline else "none")


# ------------------------------------------------------------------------------------------------------------- DOCX
def _docx(data: bytes) -> Layout:
    from docx import Document
    from docx.oxml.ns import qn
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    doc = Document(io.BytesIO(data))
    elements: list[Element] = []
    rels = doc.part.related_parts

    def pictures_in(paragraph_xml) -> list[str]:
        ids = paragraph_xml.xpath(".//a:blip/@r:embed")
        return [i for i in ids if i in rels and hasattr(rels[i], "blob")]

    import hashlib

    blobs: dict[str, bytes] = {}
    for rid in {i for child in doc.element.body.iterchildren() if child.tag == qn("w:p") for i in pictures_in(child)}:
        blob = rels[rid].blob
        blobs[hashlib.sha1(blob).hexdigest()] = blob  # noqa: S324 — a fingerprint, not security
    texts = read_pictures(blobs)
    for child in doc.element.body.iterchildren():
        if child.tag == qn("w:p"):
            p = Paragraph(child, doc)
            text = p.text.strip()
            for rid in pictures_in(child):
                ocr = texts.get(hashlib.sha1(rels[rid].blob).hexdigest())  # noqa: S324
                if ocr:
                    elements.append(Element(0, "figure", _clip("Picture text: " + ocr[0])))
            if not text:
                continue
            style = (p.style.name if p.style is not None else "") or ""
            heading = re.match(r"Heading (\d)", style)
            if heading or style == "Title":
                elements.append(Element(0, "heading", _clip(text), int(heading.group(1)) if heading else 1))
            elif style.startswith("List") or child.find(f"{qn('w:pPr')}/{qn('w:numPr')}") is not None:
                elements.append(Element(0, "list_item", _clip(text)))
            else:
                elements.append(Element(0, "paragraph", _clip(text)))
        elif child.tag == qn("w:tbl"):
            table = Table(child, doc)
            rows = [" | ".join(c.text.strip() for c in row.cells if c.text.strip()) for row in table.rows]
            if any(rows):
                elements.append(Element(0, "table", _clip("\n".join(r for r in rows if r))))
    pages, elements = _sectioned(elements, "paragraphs")
    outline = _outline_from_headings(elements)
    return Layout(pages, elements, outline, "headings" if outline else "none")


# ------------------------------------------------------------------------------------------------------------- others
def _txt(data: bytes) -> Layout:
    elements = text_elements(data.decode("utf-8", errors="replace"), 0)
    pages, elements = _sectioned(elements, "paragraphs")
    outline = _outline_from_headings(elements)
    return Layout(pages, elements, outline, "headings" if outline else "none")


def _image(data: bytes, mime: str) -> Layout:
    import asyncio
    import logging

    from app.providers.registry import get_sarvam, get_tesseract

    sarvam = get_sarvam()
    if sarvam.configured:
        try:
            ext = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "png")
            result = asyncio.run(sarvam.parse_document(data, filename=f"image.{ext}", language="en-IN"))
            text = "\n".join(p.text for p in result.pages).strip()
            if text:
                language = result.pages[0].language if result.pages else None
                return Layout([Page(1, "ocr", "sarvam", language)], text_elements(text, 1), [], "none")
        except Exception as exc:  # noqa: BLE001 — fall back to offline OCR
            logging.getLogger("nexora.documents").warning("Sarvam image OCR failed: %s", exc)
    tesseract = get_tesseract()
    if tesseract.configured:
        result = tesseract.read(data)
        if result.text.strip():
            return Layout([Page(1, "ocr", "tesseract", None, result.confidence)], text_elements(result.text, 1), [],
                          "none")
    return Layout([], [], [], "none", notes=["No text could be read from this image."])


def extract(data: bytes, kind: str, mime: str = "") -> Layout:
    """Layout of a material file; legacy .doc/.ppt need conversion and give an empty layout."""
    if kind == "pdf":
        layout = _pdf(data)
    elif kind == "pptx":
        layout = _pptx(data)
    elif kind == "docx":
        layout = _docx(data)
    elif kind == "txt":
        layout = _txt(data)
    elif kind == "image":
        layout = _image(data, mime)
    else:
        return Layout([], [], [], "none", notes=["Old .doc/.ppt files need converting before they can be read."])
    _number_and_path(layout.elements)
    return layout


def _number_and_path(elements: list[Element]) -> None:
    """Sequence numbers per page and the heading path ('Unit 2 › Search › BFS') each element sits under."""
    stack: list[tuple[int, str]] = []
    seq: Counter = Counter()
    for e in elements:
        seq[e.page_no] += 1
        e.seq = seq[e.page_no]
        if e.kind == "heading":
            level = e.heading_level or 1
            stack = [(lv, t) for lv, t in stack if lv < level]
            e.section_path = [t for _, t in stack]
            stack.append((level, e.text[:120]))
        else:
            e.section_path = [t for _, t in stack][-4:]
