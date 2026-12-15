"""NCERT textbook zip to its chapters, read from the book's own files.

A zip from ncert.nic.in holds `<code>ps.pdf` (the prelims, with the contents page) and the chapter files
`<code>01.pdf` .. `<code>NN.pdf`. The chapters are read twice and must agree:

1. the contents page lists every chapter with the page it starts on (read line by line from page coordinates);
2. each chapter's title must be printed on its own first page, found by counting the pages of the chapter files.

A title the chapter page does not print, a page that falls outside the files, or chapter numbers out of order raise
`Mismatch`, so the build fails instead of saving a wrong syllabus. Only numbers and titles leave this module: the
book's text never does.

Books differ, and this reader follows what each one prints:
- most books number their chapters ("1. Mango Treat", "Chapter 3: Double Century", "Chapter 1" above the title);
  then only the numbered entries are chapters, and extras such as "Picture Reading", "Puzzles" or "Self Assessment"
  are not;
- the English books for classes 1 and 2 (Mridang) and class 6 (Poorvi) number their units, not their chapters; there
  every entry with a page is a chapter;
- a chapter file can start with its unit's opening pages, and Poorvi keeps a whole unit (three or four chapters) in one
  file, so `first_page` says where in its file a chapter starts.
"""

from __future__ import annotations

import re
import zipfile
from collections import Counter
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

import pypdfium2 as pdfium
from pdf_text import page_lines, stream_text


class Mismatch(Exception):
    """The chapter files and the contents page do not agree."""


@dataclass(frozen=True)
class Chapter:
    number: int  # position in the book, 1..N
    title: str  # as printed on the contents page
    pdf_name: str  # the chapter file that holds it
    pages: int  # pages of the chapter
    first_page: int = 1  # page of `pdf_name` where the chapter starts
    book_page: int = 0  # page number printed in the book
    unit: str | None = None  # the book's unit or theme, when it has them
    match: str = "exact"  # how the chapter page prints the title (see `_printed`)


@dataclass
class Entry:
    """One entry of the contents page."""

    title: str
    page: int
    number: int | None = None
    unit: str | None = None


# ---------------------------------------------------------------------------------------------------------- text
ROMAN = re.compile(r"^(?=[ivxlc]+$)c{0,3}(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$", re.IGNORECASE)
UNREAD = chr(0xFFFD)  # a glyph the PDF's font gives no character for
# en and em dash (a spaced hyphen), minus, curly quotes, a hyphen some fonts draw as character 2, no-break space
PLAIN = str.maketrans({chr(0x2013): " - ", chr(0x2014): " - ", chr(0x2212): "-", chr(0x2018): "'", chr(0x2019): "'",
                       chr(0x201C): '"', chr(0x201D): '"', chr(0x02): "-", chr(0xA0): " "})


def plain(text: str) -> str:
    """Plain text: an unread glyph becomes an apostrophe inside a word ("Lina's") and a spaced hyphen between words
    ("Water - A Precious Gift"), and so do en and em dashes; curly quotes become straight."""
    text = text.translate(PLAIN)
    text = re.sub(rf"(?<=[A-Za-z]){UNREAD}(?=(s|t|d|m|ll|re|ve)\b)", "'", text)
    text = re.sub(rf"\s*{UNREAD}\s*", " - ", text)
    text = re.sub(r"(?<=\w)-\s+(?=[A-Z])|\s+-(?=\w)|\s+-\s+", " - ", text)  # "Water- A", "Water -A": a dash
    return re.sub(r"\s+", " ", text).strip()


def letters(text: str) -> str:
    return re.sub(r"[^a-z]", "", text.lower())


# ------------------------------------------------------------------------------------------------- contents page
CONTENTS = re.compile(r"^(contents\s*)+$", re.IGNORECASE)
SLUG = re.compile(r"\.indd\b|^Reprint \d{4}|^\d{1,2}[-/]\w+[-/]\d{2,4}\b", re.IGNORECASE)
PAGE = re.compile(r"^(?P<text>.*?\S)\s+(?P<page>\d{1,3})$")
MARKER = re.compile(r"^Chapter\s*(?P<n>\d+)\s*:?$", re.IGNORECASE)
NUMBERED = re.compile(r"^(?:Chapter\s*(?P<c>\d+)\s*:?|(?P<d>\d+)\s*\.)\s*(?P<title>.+)$", re.IGNORECASE)
HEADER = re.compile(r"^(Unit|Theme)\b", re.IGNORECASE)


def _contents_pages(prelims: pdfium.PdfDocument) -> list[list]:
    """The contents page and the pages that continue it (the prelims end with them)."""
    found: list[list] = []
    for page in prelims:
        lines_ = page_lines(page)
        entries = sum(1 for ln in lines_ if PAGE.match(plain(ln.text)) and not SLUG.search(ln.text))
        if not found and any(CONTENTS.match(ln.text) for ln in lines_):
            found.append(lines_)
        elif found and entries:
            found.append(lines_)
        elif found:
            break
    if not found:
        raise Mismatch("no contents page in the prelims")
    return found


def _entries(prelims: pdfium.PdfDocument) -> list[tuple[Entry, bool]]:
    """Every entry of the contents page with an Arabic page number, in reading order, each marked whether the book
    numbers it. Front matter (Roman page numbers) is left out."""
    out: list[tuple[Entry, bool]] = []
    unit: str | None = None
    open_entry: Entry | None = None  # an entry whose page number is on a later line
    numbered_open = False
    marker: int | None = None  # "Chapter 4" on a line of its own, the title on the next
    last: Entry | None = None
    header_last = False
    for page_rows in _contents_pages(prelims):
        for ln in page_rows:
            text = plain(ln.text)
            if not text or CONTENTS.match(text) or SLUG.search(text) or ROMAN.match(text):
                continue
            if ROMAN.match(text.split()[-1]) and not open_entry:  # "Foreword iii"
                header_last = False
                continue
            if m := MARKER.match(text):
                marker, header_last = int(m["n"]), False
                continue
            paged = PAGE.match(text)
            if not paged and not open_entry and (HEADER.match(text) or ln.bold):
                if header_last and unit and not HEADER.match(text) and not NUMBERED.match(text):
                    unit = f"{unit} {text}"  # a unit title on two lines
                else:
                    unit = re.sub(r"^(?:(?:Unit|Theme)\s+\w+|\d+\.)\s*[:-]?\s*", "", text, flags=re.IGNORECASE)
                header_last = True
                continue
            header_last = False
            body = paged["text"] if paged else text
            if open_entry is None:
                m = NUMBERED.match(body)
                number = int(m["c"] or m["d"]) if m else marker
                numbered = number is not None
                title = m["title"] if m else body
                marker = None
                if not paged and last is not None and not m and not re.search(r"[:,]$", body):
                    last.title = f"{last.title} {body}"  # "(Counting in Groups)", "and the Monkeys"
                    continue
                open_entry, numbered_open = Entry(title, 0, number, unit), numbered
            else:
                open_entry.title = f"{open_entry.title} {body}"
            if paged:
                open_entry.page = int(paged["page"])
                open_entry.title = plain(open_entry.title)
                out.append((open_entry, numbered_open))
                last, open_entry = open_entry, None
    if open_entry is not None:
        raise Mismatch(f"contents entry without a page number: {open_entry.title!r}")
    for entry, _ in out:
        entry.title = plain(entry.title)
    return out


def _chapter_entries(entries: list[tuple[Entry, bool]]) -> list[Entry]:
    numbered = any(n for _, n in entries)
    chapters = [e for e, n in entries if n or not numbered]
    if numbered:
        if [e.number for e in chapters] != list(range(1, len(chapters) + 1)):
            raise Mismatch(f"chapter numbers out of order: {[e.number for e in chapters]}")
    else:
        for i, e in enumerate(chapters, 1):
            e.number = i
    pages = [e.page for e in chapters]
    if pages != sorted(pages):
        raise Mismatch(f"chapter pages out of order: {pages}")
    return chapters


# ------------------------------------------------------------------------------------------------------------ zip
def _members(z: zipfile.ZipFile, code: str) -> tuple[str, dict[str, str]]:
    """The prelims and the chapter files (`<code>01.pdf` ..), by file name; folders inside the zip are ignored."""
    by_name = {PurePosixPath(n).name: n for n in z.namelist() if n.lower().endswith(".pdf")}
    prelims = by_name.get(f"{code}ps.pdf")
    if prelims is None:
        raise Mismatch(f"{code}: no prelims file {code}ps.pdf")
    chapters = {n: by_name[n] for n in sorted(by_name) if re.fullmatch(rf"{re.escape(code)}\d\d\.pdf", n)}
    if not chapters:
        raise Mismatch(f"{code}: no chapter files")
    return by_name[f"{code}ps.pdf"], chapters


def read_contents(zip_path: str | Path) -> list[Entry]:
    """The chapters the contents page of the book's prelims lists, in order."""
    zip_path = Path(zip_path)
    with zipfile.ZipFile(zip_path) as z:
        prelims, _ = _members(z, zip_path.stem)
        return _chapter_entries(_entries(pdfium.PdfDocument(z.read(prelims))))


def _printed(page, title: str) -> str | None:
    """How the page prints the title: "exact" when its letters are there in reading order or in the order the PDF
    draws them (a large heading is often drawn in pieces), "words" when every word of it is there but the page words it
    slightly differently (Math-Mela 4 lists "Pattern Around Us", its chapter page says "Patterns Around Us"), else
    None. A subtitle in brackets on the contents page ("(Shapes)") need not be printed."""
    main = re.sub(r"\s*\([^()]*\)\s*$", "", title) or title
    drawn = letters(stream_text(page))
    ordered = letters(" ".join(ln.text for ln in page_lines(page)))
    if letters(main) in drawn or letters(main) in ordered:
        return "exact"
    words = [letters(w) for w in main.split() if letters(w)]
    if words and all(w in drawn or w in ordered for w in words):
        return "words"
    return None


PAGE_NUMBER = re.compile(r"\.indd\s+(\d+)")  # the print slug at the foot of a page: "Chapter 8.indd   85"


def _first_page_number(doc: pdfium.PdfDocument) -> int | None:
    """The book page number of the file's first page, from the print slugs of its pages (the most common offset, so a
    stray slug does not count). Some files end with extra pages that carry none (Ganita Prakash)."""
    offsets: Counter[int] = Counter()
    for i in range(len(doc)):
        found = PAGE_NUMBER.findall(stream_text(doc[i]))
        if found:
            offsets[int(found[0]) - i] += 1
    return offsets.most_common(1)[0][0] if offsets else None


def read_book(zip_path: str | Path) -> list[Chapter]:
    """Every chapter of a book: its contents-page title, checked against the chapter's own first page."""
    zip_path = Path(zip_path)
    code = zip_path.stem
    with zipfile.ZipFile(zip_path) as z:
        prelims, files = _members(z, code)
        entries = _entries(pdfium.PdfDocument(z.read(prelims)))
        chapters = _chapter_entries(entries)
        docs = {name: pdfium.PdfDocument(z.read(member)) for name, member in files.items()}
    # the book page each chapter file starts on, from the page numbers its pages carry; a file without any follows
    # the one before it
    spans: list[tuple[str, int, int]] = []  # file, first book page, first book page of the next file
    start = 1
    for name, doc in docs.items():
        start = _first_page_number(doc) or start
        spans.append((name, start, start + len(doc)))
        start += len(doc)
    spans = [(n, s, min(e, spans[i + 1][1]) if i + 1 < len(spans) else e) for i, (n, s, e) in enumerate(spans)]
    starts = sorted({e.page for e, _ in entries})
    out: list[Chapter] = []
    for entry in chapters:
        span = next(((n, s, e) for n, s, e in spans if s <= entry.page < e), None)
        if span is None:
            raise Mismatch(f"{code}: chapter {entry.number} starts on page {entry.page}, outside every chapter file")
        name, first, file_end = span
        later = [p for p in starts if p > entry.page]
        end = min([file_end, *later[:1]])
        page_no = entry.page - first + 1
        match = _printed(docs[name][page_no - 1], entry.title)
        if match is None:
            raise Mismatch(f"{code}: chapter {entry.number} {entry.title!r} is not on page {page_no} of {name}")
        out.append(Chapter(number=entry.number or 0, title=entry.title, pdf_name=name, pages=end - entry.page,
                           first_page=page_no, book_page=entry.page, unit=entry.unit, match=match))
    return out


IMPRINT = re.compile(r"^\d{4}\s*-\s*(?P<title>.+?)(?:\s+ISBN\b.*|\s+-\s+Textbook\b.*)?$")  # "0124 - Joyful Mathematics"


def read_title(zip_path: str | Path) -> str:
    """The book's title as printed in it: on the imprint page ("0335 - Our Wondrous World - Textbook for Class 3"),
    else the largest lines of the cover page. A title the imprint prints in capitals takes the cover's spelling."""
    zip_path = Path(zip_path)
    with zipfile.ZipFile(zip_path) as z:
        prelims, _ = _members(z, zip_path.stem)
        doc = pdfium.PdfDocument(z.read(prelims))
    pages = [page_lines(doc[i]) for i in range(min(4, len(doc)))]
    cover = pages[0]
    title = next((m["title"].strip() for lines in pages for ln in lines if (m := IMPRINT.match(plain(ln.text)))), "")
    if not title and cover:
        biggest = max(ln.size for ln in cover)
        title = plain(" ".join(ln.text for ln in cover if ln.size >= 0.9 * biggest))
    if title.isupper():
        title = next((plain(ln.text) for ln in cover if plain(ln.text).lower() == title.lower()), title)
    if not title:
        raise Mismatch(f"{zip_path.stem}: no title on the imprint page or the cover")
    return title
