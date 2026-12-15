"""Text of a PDF page as positioned characters and lines (pypdfium2), shared by the NCERT and Tamil Nadu readers.

Spaces are made from the gaps between characters, so a heading drawn in pieces ("Toge" "T" "her We Can") reads as one
line, and a word that a heading draws twice for a shadow effect is kept once.
"""

from __future__ import annotations

import ctypes
import math
import re
import unicodedata
from dataclasses import dataclass

import pypdfium2 as pdfium
import pypdfium2.raw as raw


@dataclass(frozen=True)
class Char:
    ch: str
    x0: float
    x1: float
    y: float  # baseline
    top: float
    bottom: float
    size: float
    bold: bool

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2

    @property
    def cy(self) -> float:
        return (self.top + self.bottom) / 2


@dataclass(frozen=True)
class Line:
    text: str
    x: float
    y: float
    size: float
    bold: bool  # most of the line is bold (a heading)
    lead_bold: bool = False  # the line starts with a bold word (a label such as "Work:" or "Greetings -")
    tail_bold: bool = False  # the line ends with a bold word (a bold label that goes on to the next line)


def _font_name(textpage: pdfium.PdfTextPage, index: int) -> str:
    buf = ctypes.create_string_buffer(128)
    flags = ctypes.c_int(0)
    n = raw.FPDFText_GetFontInfo(textpage.raw, index, buf, 128, ctypes.byref(flags))
    return buf.raw[: max(n - 1, 0)].decode("latin-1", "replace") if n else ""


SUB_BULLET = chr(0x25E6)  # a second-level bullet; Word draws it as a letter "o" in Courier New


def _upright(textpage: pdfium.PdfTextPage, index: int) -> bool:
    angle = raw.FPDFText_GetCharAngle(textpage.raw, index)
    return angle < 0 or min(angle, 2 * math.pi - angle) < math.radians(2)


def chars(page: pdfium.PdfPage, *, upright: bool = False) -> list[Char]:
    """Every drawn character of a page, shadows and double strikes dropped. pdfium's generated spaces are kept after
    the character before them; generated line breaks are not. With `upright`, text drawn at an angle (a diagonal
    watermark, a column label turned on its side) is left out."""
    tp = page.get_textpage()
    out: list[Char] = []
    seen: dict[tuple[str, int, int], list[Char]] = {}
    high: int | None = None  # the first half of a character outside the Basic Multilingual Plane
    for i in range(tp.count_chars()):
        code = raw.FPDFText_GetUnicode(tp.raw, i)
        if 0xD800 <= code <= 0xDBFF:
            high = code
            continue
        if 0xDC00 <= code <= 0xDFFF:
            code = 0x10000 + ((high or 0xD800) - 0xD800) * 0x400 + (code - 0xDC00) if high else 0
            high = None
        ch = chr(code) if code else ""
        if 0x1D400 <= code <= 0x1D7FF:  # mathematical italic and bold letters: the plain letter
            ch = unicodedata.normalize("NFKC", ch)
        if not ch or ch in "\r\n":
            continue
        if ch == chr(2):
            ch = "-"  # a hyphen some fonts name with character 2
        if raw.FPDFText_IsGenerated(tp.raw, i) == 1:
            if ch == " " and out:  # a space pdfium sees between two words: kept after the character before it
                prev = out[-1]
                out.append(Char(" ", prev.x1, prev.x1, prev.y, prev.top, prev.bottom, prev.size, prev.bold))
            continue
        if upright and not _upright(tp, i):
            continue
        x0, lb, x1, lt = tp.get_charbox(i, loose=True)
        _, bottom, _, top = tp.get_charbox(i)
        ox, oy = ctypes.c_double(), ctypes.c_double()
        raw.FPDFText_GetCharOrigin(tp.raw, i, ctypes.byref(ox), ctypes.byref(oy))
        size = (lt - lb) or raw.FPDFText_GetFontSize(tp.raw, i) or 10.0  # the drawn size, whatever the text matrix
        font = _font_name(tp, i)
        weight = raw.FPDFText_GetFontWeight(tp.raw, i)
        bold = weight >= 600 or bool(re.search(r"Bold|Black|Heavy", font))
        if ch == "o" and "Courier" in font:
            ch = SUB_BULLET
        c = Char(ch, x0, x1, oy.value, top, bottom, size, bold)
        if not ch.isspace():
            key = (ch, round(c.x0 / 4), round(c.y / 4))
            near = [d for dx in (-1, 0, 1) for dy in (-1, 0, 1) for d in seen.get((ch, key[1] + dx, key[2] + dy), [])]
            if any(abs(d.x0 - c.x0) < 0.12 * size and abs(d.y - c.y) < 0.12 * size for d in near):
                continue  # the same glyph again at (almost) the same place: a shadow or a double strike
            seen.setdefault(key, []).append(c)
        out.append(c)
    tp.close()
    return out


def _digit_runs(cs: list[Char]) -> list[list[Char]]:
    runs: list[list[Char]] = []
    for c in sorted((c for c in cs if c.ch.isdigit()), key=lambda c: (round(c.y, 1), c.x0)):
        last = runs[-1][-1] if runs else None
        if last is not None and abs(last.y - c.y) < 0.3 * c.size and 0 <= c.x0 - last.x1 < 0.3 * c.size:
            runs[-1].append(c)
        else:
            runs.append([c])
    return runs


def stacked_fractions(cs: list[Char]) -> list[Char]:
    """A fraction set as a small numerator above a small denominator, around a line of larger text, becomes one
    "1/2" on that line ("fractions in daily life (e.g., 1/2, 1/4)")."""
    runs = _digit_runs(cs)
    used: set[int] = set()
    merged: list[Char] = []
    for top in runs:
        for low in runs:
            a, b = top[0], low[0]
            if id(a) in used or id(b) in used or a is b:
                continue
            gap = a.y - b.y
            if not (abs(a.x0 - b.x0) < 0.6 * a.size and 0.8 * a.size <= gap <= 2.0 * a.size and a.size == b.size):
                continue
            mid = (a.y + b.y) / 2
            line = [m for m in cs if not m.ch.isdigit() and not m.ch.isspace() and abs(m.y - mid) < 0.3 * m.size
                    and m.size > 1.1 * a.size and abs(m.x0 - a.x0) < 3 * m.size]
            if not line:
                continue
            ref = line[0]
            used.update(id(c) for c in top + low)
            text = "".join(c.ch for c in top) + "/" + "".join(c.ch for c in low)
            merged.append(Char(text, min(a.x0, b.x0), max(top[-1].x1, low[-1].x1), ref.y, ref.top, ref.bottom,
                               ref.size, ref.bold))
    return [c for c in cs if id(c) not in used] + merged


def to_lines(cs: list[Char]) -> list[Line]:
    """Characters to lines, top to bottom, each read left to right; a gap wider than a quarter of the type size is a
    space."""
    rows: list[list[Char]] = []
    for c in sorted(stacked_fractions(cs), key=lambda c: -c.y):
        for row in rows:
            ref = row[0]
            if abs(ref.y - c.y) <= max(2.0, 0.4 * min(ref.size, c.size)):
                row.append(c)
                break
        else:
            rows.append([c])
    out = []
    for row in rows:
        row.sort(key=lambda c: c.x0)
        text, prev = "", None
        for c in row:
            if c.ch.isspace():
                text += " "
            else:
                if prev is not None and c.x0 - prev.x1 > 0.22 * min(prev.size, c.size) and "-" not in (prev.ch, c.ch):
                    text += " "
                text += c.ch
            prev = c
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            shown = [c for c in row if not c.ch.isspace()]
            letters = [c for c in shown if c.ch.isalnum()]
            out.append(Line(text, row[0].x0, row[0].y, max(c.size for c in shown),
                            sum(c.bold for c in shown) > len(shown) / 2, bool(letters) and letters[0].bold,
                            bool(letters) and letters[-1].bold))
    return out


def page_lines(page: pdfium.PdfPage, *, upright: bool = False) -> list[Line]:
    return to_lines(chars(page, upright=upright))


def stream_text(page: pdfium.PdfPage) -> str:
    """The page's text in the order the PDF draws it."""
    tp = page.get_textpage()
    try:
        return tp.get_text_range()
    finally:
        tp.close()
