"""Local OCR for syllabus pages that have no text layer (scans, or text "flattened" into drawn shapes).

Pipeline per page: render with PDFium → RapidOCR (detection + recognition, angle classifier off because
syllabus pages are upright) → boxes grouped into reading-order lines → outcome tables re-assembled
(``CO1`` label + its wrapped description + level) → spacing repair for words the recogniser glued together
(``ARTIFICIALINTELLIGENCE`` → ``ARTIFICIAL INTELLIGENCE``) using the document's own vocabulary.

Everything here is optional: when the packages are missing, :func:`ocr_available` is False and the extractor
reports the unreadable pages instead of guessing. Tamil/Telugu OCR is handled by Sarvam (09R).
"""

from __future__ import annotations

import io
import logging
import re
import threading
from dataclasses import dataclass
from functools import lru_cache

logger = logging.getLogger("nexora.ocr")

RENDER_SCALE = 2.5
MAX_OCR_PAGES = 15

_engine_lock = threading.Lock()


@dataclass
class Box:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    conf: float

    @property
    def h(self) -> float:
        return self.y1 - self.y0

    @property
    def yc(self) -> float:
        return (self.y0 + self.y1) / 2


@dataclass
class OcrPage:
    text: str
    confidence: float
    lines: int


def ocr_available() -> bool:
    try:
        import numpy  # noqa: F401
        import pypdfium2  # noqa: F401
        import rapidocr_onnxruntime  # noqa: F401
    except ImportError:
        return False
    return True


@lru_cache(maxsize=1)
def _engine():
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR(text_score=0.3, det_unclip_ratio=2.0, det_box_thresh=0.3, use_angle_cls=False)


def ocr_pdf_pages(data: bytes, page_numbers: list[int]) -> dict[int, OcrPage]:
    """OCR the given 1-based pages of a PDF. Returns only pages that produced text."""
    import numpy as np
    import pypdfium2 as pdfium

    out: dict[int, OcrPage] = {}
    pdf = pdfium.PdfDocument(io.BytesIO(data))
    try:
        raw: dict[int, list[Box]] = {}
        for number in page_numbers[:MAX_OCR_PAGES]:
            image = pdf[number - 1].render(scale=RENDER_SCALE).to_pil().convert("RGB")
            with _engine_lock:
                result, _ = _engine()(np.array(image), use_cls=False)
            raw[number] = [
                Box(min(p[0] for p in quad), min(p[1] for p in quad), max(p[0] for p in quad),
                    max(p[1] for p in quad), text.strip(), float(conf))
                for quad, text, conf in (result or [])
                if text and text.strip()
            ]
    finally:
        pdf.close()
    vocab = build_vocabulary(" ".join(b.text for boxes in raw.values() for b in boxes))
    for number, boxes in raw.items():
        if not boxes:
            continue
        lines = assemble_lines(boxes)
        text = "\n".join(repair_spacing(line, vocab) for line in lines)
        out[number] = OcrPage(text=text, confidence=sum(b.conf for b in boxes) / len(boxes), lines=len(lines))
    return out


# ------------------------------------------------------------------------------------- layout
CO_LABEL_RE = re.compile(r"^CO\s?-?\s?\d{1,2}$", re.IGNORECASE)
LEVEL_RE = re.compile(r"^(K[1-6]|BTL\s?-?[1-6]|L[1-6]|U|AP|AN|EV|CR|R|E|C|A)$")


def _merge_outcome_tables(boxes: list[Box]) -> tuple[list[Box], list[Box]]:
    """Re-assemble table rows like ``CO 1 | description over two lines | U`` into one synthetic box."""
    labels = sorted((b for b in boxes if CO_LABEL_RE.match(b.text)), key=lambda b: b.yc)
    if len(labels) < 2:
        return boxes, []
    h = sorted(b.h for b in boxes)[len(boxes) // 2]
    right_of = max(b.x1 for b in labels)
    top, bottom = labels[0].y0 - 2.2 * h, labels[-1].y1 + 2.2 * h
    groups: dict[int, list[Box]] = {i: [] for i in range(len(labels))}
    used: set[int] = set()
    for b in boxes:
        if b in labels or b.x0 <= right_of or not (top <= b.yc <= bottom):
            continue
        nearest = min(range(len(labels)), key=lambda i: abs(labels[i].yc - b.yc))
        if abs(labels[nearest].yc - b.yc) <= 2.2 * h:
            groups[nearest].append(b)
            used.add(id(b))
    merged = []
    for i, label in enumerate(labels):
        parts = sorted(groups[i], key=lambda b: (round(b.yc / h), b.x0))
        levels = [b.text for b in parts if LEVEL_RE.match(b.text)]
        words = [b.text for b in parts if not LEVEL_RE.match(b.text)]
        code = re.sub(r"\W", "", label.text).upper()
        text = f"{code}: {' '.join(words)}" + (f" ({levels[0]})" if levels else "")
        merged.append(Box(label.x0, label.y0, max([label.x1] + [b.x1 for b in parts]), label.y1, text,
                          min([label.conf] + [b.conf for b in parts])))
    rest = [b for b in boxes if b not in labels and id(b) not in used]
    return rest, merged


def assemble_lines(boxes: list[Box]) -> list[str]:
    boxes, merged = _merge_outcome_tables(boxes)
    boxes = sorted(boxes + merged, key=lambda b: (b.yc, b.x0))
    if not boxes:
        return []
    h = sorted(b.h for b in boxes)[len(boxes) // 2]
    rows: list[list[Box]] = []
    for b in boxes:
        if rows and abs(rows[-1][0].yc - b.yc) <= 0.45 * h:
            rows[-1].append(b)
        else:
            rows.append([b])
    return [" ".join(b.text for b in sorted(row, key=lambda b: b.x0)) for row in rows]


# ------------------------------------------------------------------------------------- spacing repair
# Words common in syllabi; the document's own words are added at run time.
BASE_WORDS = """
a about access advanced agent agents ai algorithm algorithms all alpha analysis analytics and application applications
apply applied approach architecture artificial assessment automation basic basics batch beta big book books by calculus
case chemistry classification cloud clustering college communication component components computation computational
computer computing concepts control course data database databases decision deep department design development digital
discrete distributed dynamic edition education electrical electronics elements embedded emerging engineering
environment ethical ethics evaluation experiment experiments expert exercises field file for formal foundations from
functions fundamental fundamentals game general graph graphics hardware history hours human image implementation in
industry information instrumentation intelligence intelligent interaction internet introduction knowledge lab
laboratory language languages learning linear list logic machine management mathematics measurement mechanics
methods microprocessor microprocessors mining mobile model modeling models modern network networks neural no object
objectives of on operating optimization oriented outcomes page part periods physics practical principles probability
problem problems processing programming project question reasoning reference references regression relational
representation research resources robotics science search security semester sensors signal signals software solving
statistics structure structures system systems technique techniques technology text textbook textbooks theory to
tools total trends unit units using vision web with
""".split()

GLUED_RE = re.compile(r"[A-Za-z&]{12,}")


def build_vocabulary(text: str) -> frozenset[str]:
    # Only words the recogniser clearly separated (lower/Title case); ALL-CAPS runs may be glued words.
    words = {
        w.lower() for w in re.findall(r"[A-Za-z]{2,}", text) if len(w) <= 13 and not (w.isupper() and len(w) > 5)
    }
    return frozenset(words | set(BASE_WORDS))


def _split_camel(match: re.Match[str], vocab: frozenset[str]) -> str:
    """TotalHours → Total Hours, but keep product names such as TensorFlow or PyTorch."""
    word = match.group(0)
    parts = re.findall(r"[A-Z][a-z]+|[a-z]+", word)
    if len(parts) > 1 and all(p.lower() in vocab and len(p) > 2 for p in parts) and word.lower() not in vocab:
        return " ".join(parts)
    return word


def segment(token: str, vocab: frozenset[str]) -> str | None:
    """Split a glued run of letters into known words (min-cost DP). None when it cannot be explained."""
    low = token.lower()
    n = len(low)
    best: list[tuple[float, int] | None] = [None] * (n + 1)
    best[0] = (0.0, 0)
    for i in range(1, n + 1):
        for j in range(max(0, i - 18), i):
            if best[j] is None:
                continue
            piece = low[j:i]
            if piece in vocab and (len(piece) > 1 or piece in {"a"}):
                cost = best[j][0] + 1.0
            elif i - j == 1:
                cost = best[j][0] + 6.0  # an unexplained single character
            else:
                continue
            if best[i] is None or cost < best[i][0]:
                best[i] = (cost, j)
    if best[n] is None:
        return None
    cuts, i = [], n
    while i > 0:
        j = best[i][1]
        cuts.append((j, i))
        i = j
    cuts.reverse()
    unknown = sum(1 for j, i in cuts if i - j == 1 and low[j:i] not in vocab)
    if unknown > max(1, n // 10):
        return None
    return " ".join(token[j:i] for j, i in cuts)


def repair_spacing(line: str, vocab: frozenset[str]) -> str:
    if "://" in line or "www." in line:
        return line
    line = re.sub(r"\bUNIT\s*([IVX]{1,4}|\d{1,2})\s*[-–—]\s*", r"UNIT \1 – ", line)
    line = re.sub(r"\b(XA)l\b", "XAI", line)
    line = re.sub(r"\bAl\b", "AI", line)  # OCR reads the capital I of "AI" as a lower-case l

    def fix(match: re.Match[str]) -> str:
        token = match.group(0)
        pieces = token.split("&")
        out = []
        for piece in pieces:
            if len(piece) < 12 or piece.lower() in vocab:
                out.append(piece)
                continue
            seg = segment(piece, vocab)
            out.append(seg if seg else piece)
        return " & ".join(p.strip() for p in out)

    line = GLUED_RE.sub(fix, line)
    line = re.sub(r"\b[A-Za-z][a-z]+(?:[A-Z][a-z]+)+\b", lambda m: _split_camel(m, vocab), line)
    line = re.sub(r"(?<=[:,])(?=[A-Za-z0-9])", " ", line)  # Hours:30 → Hours: 30
    # 30Periods → 30 Periods; ordinals (6th, 2nd) and course codes (25ADC01) are left alone.
    line = re.sub(r"(?<=\d)(?=[A-Z][a-z]{2,}|[a-z]{3,})", " ", line)
    line = re.sub(r"^(\d{1,2})\.\s*[\[\]|]?\s*(?=[A-Za-z])", r"\1. ", line)  # 8.Basic / 2.[ Denis → 8. Basic
    line = re.sub(r"\bAI(?=[A-Z][a-z])", "AI ", line)  # AITools → AI Tools
    return re.sub(r"\s{2,}", " ", line).strip()
