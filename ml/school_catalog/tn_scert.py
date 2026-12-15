"""Tamil Nadu SCERT syllabus tables (Tamil Nadu Curriculum Framework 2025, Proposed Draft Syllabus) to units and
topics per class.

The principle of the rulings: keep each document's own structure and words, and invent nothing. A topic can have
one level of subtopics.

Most tables have one content column per class under a "Class-1", "Class - III" or "CLASS 6" header, and rows of
competencies of the curricular goals, coded "C-1.9" ("C 1.5", "C1.4", "C.1.1" and "C - 7.1" are printed too and are
written "C-1.5"). Per class:
- a unit is one table row that has content in that class's column, titled with all its codes and texts
  ("C-1.2 ...; C-1.3 ..."), keyed by its codes joined with "+" (the row's number when it has no code);
- an empty column, or one that says "--------", means the row is not in that class.

What a column holds differs by document (`LAYOUTS`):
- primary maths: bullets, each a topic;
- primary social: bullets are topics, the "o" items under them their subtopics;
- upper maths: a bold sub-heading is a topic and the bullets under it its subtopics (bullets before any sub-heading are
  topics);
- upper science: a bold heading line is a topic; its list, split at top-level commas (and where a bold label starts a
  line), gives the subtopics; a list without commas is one subtopic per printed line;
- upper social: each numbered paragraph is one topic, word for word (its number is dropped, as a bullet glyph is);
- English: the learning outcome bullets are the topics (the lead-in "The children can" is not); a grammar row without
  bullets gives one topic per entry, each entry starting with its bold label;
- EVS (classes 1-2): no codes; each class has a Content and a Learning Outcome column; the theme printed at the head
  of the Content cell is the unit, its bullets the topics, the Learning Outcome bullets the unit's outcomes;
- primary science: the detailed per-class tables (pages 5 to 15, a "CLASS 3" row above each): the bold theme is the
  unit, the content bullets its topics (the letters A., B., C. only group them), the learning outcomes its outcomes.

Cells are read from page coordinates: the table's ruling lines give the rows and, row by row, the columns. A row that
goes on over a page break carries on its unit; a bullet that goes on there starts without a glyph. Rows across the
whole table (curricular goals, titles, notes) are not units, and text drawn at an angle (the diagonal "TNSCERT-DRAFT
SYLLABUS" watermark, turned column labels) is not read.

The Tamil files are not read: their text layer gives wrong Tamil letters (page 1 shows "vadivamaippu", the text
layer has "vadivalaippu"), so reading them needs OCR with a Tamil model.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

import pypdfium2 as pdfium
from pdf_text import SUB_BULLET, Char, Line, chars, to_lines
from pypdfium2 import raw


class Unreadable(Exception):
    """The document cannot be read faithfully."""


@dataclass
class Topic:
    title: str
    subtopics: list[str] = field(default_factory=list)
    heading: bool = False  # a sub-heading of the document: what follows it are its subtopics
    lines: list[Line] = field(default_factory=list, repr=False)  # a heading's list before it is split (upper science)


@dataclass
class Unit:
    code: str  # "C-1.9", "C-1.2+C-1.3", "3.1" as printed, or "" when the table has no codes
    title: str  # as printed, codes normalised: "C-1.9 Measures ...", "C-1.2 ...; C-1.3 ...", or the theme
    topics: list[Topic] = field(default_factory=list)
    page: int = 0  # page where its row starts
    row: int = 0  # its row's number in the document (or in the class's table), the key of a unit without a code
    outcomes: list[str] = field(default_factory=list)

    @property
    def key(self) -> str:
        return self.code or str(self.row)


@dataclass
class Cell:
    x0: float
    x1: float
    lines: list[Line]


@dataclass
class Band:
    """One table row of a page, with its cells left to right."""

    page: int
    cells: list[Cell]


@dataclass
class Row:
    """A content row of a table with class columns: the cells left of them, and each class's cells."""

    page: int
    label: list[Line]
    classes: dict[int, list[Cell]]


# ----------------------------------------------------------------------------------------------------------- text
BULLET = chr(0x2022)
BULLETS = {chr(c) for c in (0x2022, 0x25AA, 0x25CF, 0x2219, 0xF0B7, 0xF0A7, 0xF0D8, 0x27A2, 0xFFFD)}
PLAIN = str.maketrans({chr(0x2013): "-", chr(0x2014): "-", chr(0x2212): "-", chr(0x2018): "'", chr(0x2019): "'",
                       chr(0x201C): '"', chr(0x201D): '"', chr(0x02): "-", chr(0xA0): " "})
CODE = r"C\s*[-.]?\s*(\d{1,2})\s*\.\s*(\d{1,2})(?!\d)"
CODE_AT_START = re.compile(rf"^\s*{CODE}")
CODES = re.compile(rf"(?:^|(?<=\s)){CODE}\.?\s*:?")
BARE_CODES = re.compile(r"(?:^|(?<=[.)]\s))(\d)\.(\d)(?=\s+[A-Z])")  # "3.1 Writes ..." (English, classes 3 to 5)
ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8}
CLASS = re.compile(r"\bclass\s*-?\s*(\d{1,2}|VIII|VII|VI|IV|V|III|II|I)\b", re.IGNORECASE)
HEADER_WORDS = {"competency", "competencies", "content", "learning outcome", "learning outcomes", "skill", "skills",
                "skill subset", "theme"}
NONE_HERE = re.compile(r"^-{3,}$")  # "--------": no content for this class
LEAD_IN = re.compile(r"^(the children can|students can)\b", re.IGNORECASE)
GRAMMAR_LEAD_IN = re.compile(r"^the children learn and practise", re.IGNORECASE)
NUMBERED = re.compile(r"^(\d{1,2})\s*\.\s*(?=\S)")
GROUP = re.compile(r"^[A-Z]\.(\s+\S.*)?$")  # "A.", "B. Forces": a group label of primary science, in bold

LAYOUTS = {
    "primary_maths": "bullets", "primary_social": "two_levels", "upper_maths": "headed",
    "upper_science": "heading_list", "upper_social": "numbered", "primary_english": "outcomes",
    "upper_english": "outcomes", "primary_evs": "content_outcomes", "primary_science": "class_tables",
}
TAMIL = ("the text layer of the Tamil files gives wrong Tamil letters (page 1 shows vadivamaippu, the text layer "
         "vadivalaippu); reading them needs OCR with a Tamil model")


def tidy(text: str) -> str:
    return re.sub(r"\s+", " ", text.translate(PLAIN)).strip()


def normalise_code(text: str) -> str | None:
    """"C 1.5", "C1.4", "C - 7.1", "C.1.1" -> "C-1.5" .. ; None when the text does not start with a code."""
    m = CODE_AT_START.match(tidy(text))
    return f"C-{int(m[1])}.{int(m[2])}" if m else None


def join(lines: list[str]) -> str:
    out = ""
    for line in lines:
        line = tidy(line)
        if not out:
            out = line
        elif re.search(r"[A-Za-z]-$", out) and line[:1].islower():
            out += line  # a word broken at the end of a line ("big-" / "small", "Hunter-" / "gatherers")
        elif line:
            out += " " + line
    return tidy(out)


def glyph(line: str) -> tuple[str | None, str]:
    """The bullet a line starts with (BULLET, or SUB_BULLET for an "o" item), and its text."""
    stripped = line.lstrip()
    if stripped[:1] in BULLETS:
        return BULLET, stripped[1:].strip()
    if stripped[:1] == SUB_BULLET:
        return SUB_BULLET, stripped[1:].strip()
    return None, stripped


def _open_bracket(text: str) -> bool:
    return text.count("(") > text.count(")")


def _closes_first(text: str) -> bool:
    close, open_ = text.find(")"), text.find("(")
    return close >= 0 and (open_ < 0 or close < open_)


def split_list(lines: list[str] | list[Line]) -> list[str]:
    """A heading's list as subtopics: split at commas outside brackets, and where a line starts with a bold label
    ("Magnetism: ..."). A list without any comma is one subtopic per printed line, a line that leaves a bracket open
    going on to the next."""
    segments: list[list[str]] = []
    label_goes_on = False
    for line in lines:
        text, label = (line, False) if isinstance(line, str) else (line.text, line.lead_bold)
        if label and not label_goes_on or not segments:
            segments.append([text])
        else:
            segments[-1].append(text)
        label_goes_on = not isinstance(line, str) and line.tail_bold
    out: list[str] = []
    for segment in segments:
        pieces, depth, current = [], 0, ""
        for ch in join(segment):
            depth += (ch == "(") - (ch == ")")
            if ch == "," and depth <= 0:
                pieces.append(current)
                current = ""
            else:
                current += ch
        pieces.append(current)
        if len(pieces) == 1 and len(segment) > 1:
            pieces = []
            for text in segment:
                if pieces and _open_bracket(pieces[-1]):
                    pieces[-1] = join([pieces[-1], text])
                else:
                    pieces.append(tidy(text))
        out += [tidy(p) for p in pieces if tidy(p)]
    return out


def codes_in(text: str, bare: bool = False) -> list[tuple[int, int, str]]:
    """Every competency code in a label: (start, end, code)."""
    found = [(m.start(), m.end(), f"C-{int(m[1])}.{int(m[2])}") for m in CODES.finditer(text)]
    if bare and not found:
        found = [(m.start(), m.end(), f"{m[1]}.{m[2]}") for m in BARE_CODES.finditer(text)]
    return found


def titled(text: str, bare: bool = False) -> tuple[str, str]:
    """A row label as (codes joined with "+", title "C-1.2 ...; C-1.3 ...")."""
    text = tidy(text)
    found = codes_in(text, bare)
    if not found:
        return "", text
    parts = []
    for i, (_, end, code) in enumerate(found):
        stop = found[i + 1][0] if i + 1 < len(found) else len(text)
        parts.append(tidy(f"{code} {text[end:stop].strip().rstrip(';')}"))
    lead = text[: found[0][0]].strip()
    title = "; ".join(parts)
    return "+".join(code for _, _, code in found), f"{lead} {title}".strip()


# ---------------------------------------------------------------------------------------------------------- tables
def _segments(page: pdfium.PdfPage) -> tuple[list[tuple[float, float, float]], list[tuple[float, float, float]]]:
    """Ruling lines of the page: vertical (x, bottom, top) and horizontal (y, left, right)."""
    vs, hs = [], []
    for obj in page.get_objects(max_depth=4):
        if obj.type != raw.FPDF_PAGEOBJ_PATH:
            continue
        left, bottom, right, top = obj.get_bounds()
        if right - left < 3 and top - bottom > 5:
            vs.append(((left + right) / 2, bottom, top))
        elif top - bottom < 3 and right - left > 5:
            hs.append(((bottom + top) / 2, left, right))
    return vs, hs


def _cluster(values: list[float], tol: float) -> list[float]:
    groups: list[list[float]] = []
    for v in sorted(values):
        if groups and v - groups[-1][-1] <= tol:
            groups[-1].append(v)
        else:
            groups.append([v])
    return [sum(g) / len(g) for g in groups]


def _cells(cs: list[Char], top: float, bottom: float, edges: list[float]) -> list[Cell]:
    cells = []
    for x0, x1 in zip(edges, edges[1:], strict=False):
        inside = [c for c in cs if x0 <= c.cx < x1 and bottom <= c.cy < top]
        cells.append(Cell(x0, x1, to_lines(inside)))
    return cells


def bands(pdf_path: str | Path) -> list[Band]:
    """Every table row of the document, in order: the rows from the horizontal ruling lines, the columns of each row
    from the vertical lines that cross it."""
    doc = pdfium.PdfDocument(str(pdf_path))
    out: list[Band] = []
    try:
        for index in range(len(doc)):
            page = doc[index]
            vs, hs = _segments(page)
            if not vs or not hs:
                continue
            page_chars = chars(page, upright=True)
            ys = _cluster([y for y, _, _ in hs], 2.0)[::-1]
            for top, bottom in zip(ys, ys[1:], strict=False):
                mid = (top + bottom) / 2
                edges = _cluster([x for x, b, t in vs if b - 1 <= mid <= t + 1], 3.0)
                if len(edges) >= 2:
                    out.append(Band(index + 1, _cells(page_chars, top, bottom, edges)))
    finally:
        doc.close()
    return out


def _text(cell: Cell) -> str:
    return tidy(" ".join(line.text for line in cell.lines))


def _header(cells: list[Cell]) -> dict[int, tuple[float, float]] | None:
    """Class number -> x range of its column, when this row is the "Class-1 | Class-2" header."""
    found = {}
    for cell in cells:
        m = CLASS.search(_text(cell))
        if m:
            k = m[1].upper()
            found[ROMAN[k] if k in ROMAN else int(k)] = (cell.x0, cell.x1)
    return found if len(found) >= 2 else None


def _aligned(cells: list[Cell], columns: dict[int, tuple[float, float]], tol: float = 60.0) -> bool:
    """Whether a row belongs to the table of these class columns (its own column lines may move a little)."""
    edges = [c.x0 for c in cells] + [cells[-1].x1]
    return all(any(abs(e - x) <= tol for e in edges) for x0, x1 in columns.values() for x in (x0, x1))


def _owner(cell: Cell, columns: dict[int, tuple[float, float]]) -> int | None:
    best, share = None, 0.0
    for k, (x0, x1) in columns.items():
        overlap = min(cell.x1, x1) - max(cell.x0, x0)
        if overlap > share:
            best, share = k, overlap
    return best if share > 0.5 * (cell.x1 - cell.x0) else None


def class_rows(pdf_path: str | Path) -> list[Row]:
    """The content rows of the tables that have class columns, in order."""
    out: list[Row] = []
    columns: dict[int, tuple[float, float]] | None = None
    for band in bands(pdf_path):
        cells = band.cells
        if len(cells) < 2:
            continue  # a row across the whole table: a curricular goal, a title or a note
        header = _header(cells)
        if header:
            columns = header
            continue
        if columns is None or not _aligned(cells, columns):
            continue
        if all(_text(c).lower() in HEADER_WORDS or not _text(c) for c in cells):
            continue
        owned = {i: _owner(c, columns) for i, c in enumerate(cells)}
        if not any(owned.values()):
            continue
        first = min(i for i, k in owned.items() if k)
        classes: dict[int, list[Cell]] = {}
        for i, cell in enumerate(cells):
            if owned[i]:
                classes.setdefault(owned[i], []).append(cell)
        out.append(Row(band.page, [line for c in cells[:first] for line in c.lines], classes))
    return out


# ------------------------------------------------------------------------------------------------- column contents
def _items(layout: str, lines: list[Line]) -> list[tuple[str, str, Line]]:
    """A column's lines as (kind, text, line): kind is topic, sub, heading, list or more (goes on the item before)."""
    out: list[tuple[str, str, Line]] = []
    if layout == "outcomes":
        kept, lead_in = [], False
        for line in lines:
            text = tidy(line.text)
            if GRAMMAR_LEAD_IN.match(text):
                lead_in = True
            if lead_in:
                lead_in = not re.search(r"\blike$", text)
                continue
            if LEAD_IN.match(text) and len(text.split()) <= 3:
                continue
            kept.append(line)
        lines = kept
        bulleted = any(glyph(line.text)[0] for line in lines)
    label_goes_on = False  # a bold label that runs over the end of the line before: this line goes on with it
    for line in lines:
        text = tidy(line.text)
        entry = line.lead_bold and not label_goes_on
        label_goes_on = line.tail_bold
        if not text or NONE_HERE.match(text):
            continue
        parts = re.split(rf"\s+{chr(0x2219)}\s+", text) if layout == "bullets" else [text]
        for n, part in enumerate(parts):
            mark, body = glyph(part)
            if n > 0:
                mark = BULLET  # a bullet glyph in the middle of a line starts a bullet
            if not body:
                continue
            if layout == "bullets":
                out.append(("topic" if mark else "more", body, line))
            elif layout == "two_levels":
                out.append(("sub" if mark == SUB_BULLET else "topic" if mark else "more", body, line))
            elif layout == "headed":
                out.append(("sub" if mark else "heading" if line.bold else "more", body, line))
            elif layout == "heading_list":
                out.append(("heading" if line.bold and not mark else "list", body, line))
            elif layout == "numbered":
                m = NUMBERED.match(body)
                out.append(("topic", body[m.end():].strip(), line) if m else ("more", body, line))
            elif layout == "outcomes":
                if bulleted:
                    out.append(("topic" if mark else "more", body, line))
                else:
                    out.append(("topic" if entry else "more", body, line))
    return out


@dataclass
class _Open:
    """What a class's unit is filling, for rows and bullets that go on over a page break."""

    unit: Unit
    layout: str
    last: str = ""  # kind of the last item: topic, sub or heading


def _add(state: _Open, kind: str, text: str, line: Line) -> None:
    topics = state.unit.topics
    if kind in ("topic", "sub") and topics:
        before = topics[-1].subtopics[-1] if state.last == "sub" and topics[-1].subtopics else topics[-1].title
        if _open_bracket(before) and _closes_first(text):
            kind = "more"  # a glyph before text that closes the bracket the item before left open
    if kind == "topic":
        topics.append(Topic(text))
    elif kind == "heading":
        if state.last == "heading":
            topics[-1].title = join([topics[-1].title, text])  # a heading on two lines
        else:
            topics.append(Topic(text, heading=True))
    elif kind == "sub":  # under a sub-heading (upper maths) or under any bullet ("o" items elsewhere)
        if topics and (topics[-1].heading or state.layout != "headed"):
            topics[-1].subtopics.append(text)
        else:
            topics.append(Topic(text))
            kind = "topic"
    elif kind == "list":
        if not topics or not topics[-1].heading:
            topics.append(Topic("", heading=True))  # a list without a heading: its pieces become topics
        topics[-1].lines.append(line)
    else:  # more: goes on the item before
        if not topics:
            topics.append(Topic(text))
            kind = "topic"
        elif state.last == "sub" and topics[-1].subtopics:
            topics[-1].subtopics[-1] = join([topics[-1].subtopics[-1], text])
            kind = "sub"
        else:
            topics[-1].title = join([topics[-1].title, text])
            kind = state.last or "topic"
    state.last = kind


def _finish(units: dict[int, list[Unit]], layout: str) -> dict[int, list[Unit]]:
    for class_units in units.values():
        for unit in class_units:
            if layout == "heading_list":
                topics: list[Topic] = []
                for topic in unit.topics:
                    pieces = split_list(topic.lines)
                    if topic.title:
                        topics.append(Topic(topic.title, pieces, heading=True))
                    else:
                        topics += [Topic(p) for p in pieces]
                unit.topics = topics
            for topic in unit.topics:
                topic.lines = []
    return {k: [u for u in v if u.topics] for k, v in sorted(units.items()) if any(u.topics for u in v)}


def _competency_units(pdf_path: str | Path, layout: str) -> dict[int, list[Unit]]:
    units: dict[int, list[Unit]] = {}
    row_label, row_page, row_no = "", 0, 0
    open_: dict[int, _Open] = {}
    members: list[Unit] = []  # the units of the current row, one per class, titled when the row is complete
    bare = layout == "outcomes"

    def close_row() -> None:
        code, title = titled(row_label, bare)
        for unit in members:
            unit.code, unit.title = code, title

    for row in class_rows(pdf_path):
        label = join([line.text for line in row.label])
        if layout == "outcomes":
            starts = any(LEAD_IN.match(tidy(c.lines[0].text)) or GRAMMAR_LEAD_IN.match(tidy(c.lines[0].text))
                         for cells in row.classes.values() for c in cells if c.lines)
        else:
            starts = bool(CODE_AT_START.match(tidy(label)))
        if starts or not members and not row_no:
            if row_no:
                close_row()
            if not label and not starts:
                raise Unreadable(f"page {row.page}: a content row before any competency")
            row_label, row_page, row_no = label, row.page, row_no + 1
            open_, members = {}, []
        elif label:
            row_label = join([row_label, label])  # the competency text goes on after the page break
        for k, cells in row.classes.items():
            for kind, text, line in _items(layout, [line for c in cells for line in c.lines]):
                state = open_.get(k)
                if state is None:
                    state = open_[k] = _Open(Unit("", "", [], row_page, row_no), layout)
                    units.setdefault(k, []).append(state.unit)
                    members.append(state.unit)
                _add(state, kind, text, line)
    close_row()
    return _finish(units, layout)


def _parts(cell: Cell, theme_bold: bool) -> list[tuple[str, list[tuple[str, str, Line]], float]]:
    """A Content or Learning Outcome cell as parts (theme, bullets, top of the part). A theme is printed at the head
    of the cell (EVS: in capitals), or in bold anywhere in it (primary science, where one cell can hold two themes).
    Bullets are topic items, "o" items sub items; the bold group letters ("A.", "B. Forces") are left out."""
    parts: list[tuple[str, list[tuple[str, str, Line]], float]] = [("", [], float("inf"))]
    for line in cell.lines:
        text = tidy(line.text)
        mark, body = glyph(text)
        if not text or (mark and not body) or (line.bold and GROUP.match(text)):
            continue
        if theme_bold:
            is_theme = line.bold and not mark
        else:
            is_theme = not mark and not parts[-1][1] and len(parts) == 1 and text.upper() == text and any(
                ch.isalpha() for ch in text)
        if is_theme:
            theme, items, top = parts[-1]
            if items:
                parts.append((text, [], line.y))
            else:
                parts[-1] = (join([theme, text]), items, top)
        else:
            parts[-1][1].append(("sub" if mark == SUB_BULLET else "topic" if mark else "more", body, line))
    return parts


def _add_outcomes(unit: Unit, items: list[tuple[str, str, Line]]) -> None:
    for kind, text, _ in items:
        if kind == "more" and unit.outcomes:
            unit.outcomes[-1] = join([unit.outcomes[-1], text])
        else:
            unit.outcomes.append(text)


def _content_outcome_units(pdf_path: str | Path) -> dict[int, list[Unit]]:
    """EVS: per class a Content and a Learning Outcome column; a theme at the head of a Content cell starts a unit."""
    units: dict[int, list[Unit]] = {}
    open_: dict[int, _Open] = {}
    row_no = 0
    for row in class_rows(pdf_path):
        parts = {k: (_parts(cells[0], False)[0][:2], cells[1] if len(cells) > 1 else None)
                 for k, cells in row.classes.items()}
        if any(theme for (theme, _), _ in parts.values()):
            row_no += 1
            open_ = {}
        for k, ((theme, items), outcome_cell) in parts.items():
            if theme:
                open_[k] = _Open(Unit("", theme, [], row.page, row_no), "content_outcomes")
                units.setdefault(k, []).append(open_[k].unit)
            state = open_.get(k)
            if state is None:
                if items or (outcome_cell and outcome_cell.lines):
                    raise Unreadable(f"page {row.page}: class {k} content before any theme")
                continue
            for kind, text, line in items:
                _add(state, kind, text, line)
            if outcome_cell is not None:
                _add_outcomes(state.unit, _parts(outcome_cell, False)[0][1])
    return _finish(units, "content_outcomes")


def _class_table_units(pdf_path: str | Path) -> dict[int, list[Unit]]:
    """Primary science: a "CLASS 3" row, then a "Content | Learning Outcome" table whose bold themes start units."""
    units: dict[int, list[Unit]] = {}
    current: int | None = None
    columns: tuple[float, float, float] | None = None
    pending = ""  # a theme printed in a row across the table, for the rows under it
    state: _Open | None = None
    rows_in_class: dict[int, int] = {}
    for band in bands(pdf_path):
        cells = band.cells
        if len(cells) == 1:
            text = _text(cells[0])
            m = re.match(r"^CLASS\s*(\d)$", text, re.IGNORECASE)
            if m:
                current, columns, state = int(m[1]), None, None
            elif current and text and not re.match(r"^C\.?G\b", text) and all(line.bold for line in cells[0].lines):
                pending = text
            continue
        texts = [_text(c).lower() for c in cells]
        if all(t in HEADER_WORDS or not t for t in texts):
            ok = len(cells) == 2 and texts[0] == "content" and texts[1].startswith("learning outcome")
            columns = (cells[0].x0, cells[1].x0, cells[1].x1) if ok and current else None
            continue
        if current is None or columns is None or len(cells) != 2:
            continue
        if any(abs(a - b) > 12 for a, b in zip((cells[0].x0, cells[1].x0, cells[1].x1), columns, strict=True)):
            continue
        targets: list[tuple[float, _Open]] = []
        for n, (theme, items, top) in enumerate(_parts(cells[0], True)):
            if n == 0 and not theme and pending:
                theme = pending  # the theme was printed in the row across the table above
            if theme:
                rows_in_class[current] = rows_in_class.get(current, 0) + 1
                state = _Open(Unit("", theme, [], band.page, rows_in_class[current]), "class_tables")
                units.setdefault(current, []).append(state.unit)
                pending = ""
            if state is None:
                if items:
                    raise Unreadable(f"page {band.page}: class {current} content before any theme")
                continue
            for kind, text, line in items:
                _add(state, kind, text, line)
            targets.append((top, state))
        outcomes = [item for _, items, _ in _parts(cells[1], True) for item in items]
        for target_top, target in targets:  # an outcome belongs to the theme printed at or above its line
            _add_outcomes(target.unit, [o for o in outcomes if _owner_of(o[2].y, targets) is target])
    return _finish(units, "class_tables")


def _owner_of(y: float, targets: list[tuple[float, _Open]]) -> _Open:
    """The part a line at height y belongs to: the last one whose top is at or above it."""
    owner = targets[0][1]
    for top, state in targets:
        if top >= y - 2:
            owner = state
    return owner


def layout_of(pdf_path: str | Path) -> str | None:
    return LAYOUTS.get(re.sub(r"_(EM|TM)$", "", Path(pdf_path).stem))


def read(pdf_path: str | Path) -> dict[int, list[Unit]]:
    """Per class, its units in document order."""
    layout = layout_of(pdf_path)
    if layout is None:
        if "tamil" in Path(pdf_path).stem:
            raise Unreadable(TAMIL)
        raise Unreadable(f"no reading rule for {Path(pdf_path).name}")
    if layout == "content_outcomes":
        return _content_outcome_units(pdf_path)
    if layout == "class_tables":
        return _class_table_units(pdf_path)
    return _competency_units(pdf_path, layout)
