"""Deterministic syllabus parser (Syllabus Intelligence, 07R).

Turns raw syllabus text (pasted, or extracted/OCR'd from a university PDF/DOCX) into a canonical structure:
course (code, title, L-T-P-C) → objectives → units (hours, topics → subtopics, tools) → practicals (lab
experiments) → course outcomes (with Bloom level) → textbooks, reference books and web resources.

It is rule-based on purpose: the result is explainable, reproducible and testable, and every
uncertainty is reported as a warning instead of being guessed. Supported layouts include:

    CS3492  DATABASE MANAGEMENT SYSTEMS          L T P C  3 0 0 3      (Anna University R2021)
    UNIT I   RELATIONAL DATABASES                 10

    25ADC01                                       L T P C              (autonomous colleges, R2025 codes)
    ARTIFICIAL INTELLIGENCE AND APPLICATIONS
    SDG NO. 9, 17                                 2 0 2 3
    UNIT I – ARTIFICIAL INTELLIGENCE              6

    25IT301
    SDG NO.4,9 RELATIONAL DATABASE MANAGEMENT 3/0/2/4
    DBMS FUNDAMENTALS AND DATA MODELS             9                     (units without the word UNIT)
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import asdict, dataclass, field

ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}

COURSE_CODE = r"(?:[A-Z]{2,5}\s?\d{3,5}[A-Z]?|\d{2}[A-Z]{2,4}\d{2,4}[A-Z]?)"
LTPC_TAIL = r"\d{1,2}(?:\s*/\s*\d{1,2}(?:\.\d)?){3}|\d(?:\s+\d(?:\.\d)?){2,3}"
COURSE_HEADER_RE = re.compile(
    rf"^\s*({COURSE_CODE})\s+([A-Z][A-Za-z0-9&,'/().:\- ]{{3,}}?)(?:\s+L\s*T\s*P\s*C.*|\s+(?:{LTPC_TAIL}))?\s*$"
)
CODE_ONLY_RE = re.compile(rf"^\s*({COURSE_CODE})\s*(?:L\s*T\s*P\s*C)?\s*$")
LTPC_RE = re.compile(r"(?<![\d.])(\d{1,2})\s*[/ ]\s*(\d{1,2})\s*[/ ]\s*(\d{1,2})\s*[/ ]\s*(\d{1,2}(?:\.\d)?)\s*$")
SDG_RE = re.compile(r"\bSDG\s*(?:NOS?\.?|GOALS?)?\s*[:.]?\s*\d{1,2}(?:\s*[,&/]\s*\d{1,2})*\s*", re.IGNORECASE)
UNIT_RE = re.compile(r"^\s*(?:UNIT|Unit|MODULE|Module)\s*[-–—:.]?\s*([IVXLC]+|\d{1,2})\b\s*[-–—:.)]?\s*(.*)$")
HOURS_TAIL_RE = re.compile(r"^(.*?)[\s:–—-]+(\d{1,2})\s*(?:hrs?\.?|hours?|periods?|L)?\s*$", re.IGNORECASE)
REGULATION_RE = re.compile(
    r"\b(?:REGULATIONS?\s*[:\-]?\s*)?\bR\s?-?\s?(20\d{2})\b|\bREGULATIONS?\s*[:\-]?\s*(20\d{2})\b", re.IGNORECASE
)
OUTCOME_RE = re.compile(r"^\s*(CO\s?-?\s?\d{1,2})\s*[:.\-–)]?\s+(.+)$", re.IGNORECASE)
LEVEL_TAIL_RE = re.compile(  # "(K2)", "[U]", "[AP]" (Anna University R2025 prints levels in square brackets)
    r"\s*(?:[(\[]\s*(K[1-6]|BTL\s?-?[1-6]|L[1-6]|U|AP|AN|EV|CR|R|E|C|A|Re|Un|Ap|An|Ev|Cr)\s*[)\]]|"
    r"\s(K[1-6]|BTL\s?-?[1-6]|U|AP|AN|EV|CR))\s*$"
)
TOTAL_RE = re.compile(  # "TOTAL: 45 PERIODS", "TOTAL PERIODS (Theory): 30", "TOTAL PERIODS (Lab): 30"
    r"^\s*TOTAL(?:\s+(?:HOURS|PERIODS))?\s*(?:\(\s*(THEORY|LAB(?:ORATORY)?|PRACTICALS?)\s*\))?"
    r"\s*[:=\-–]*\s*[:=]?\s*(\d{1,3})\s*(?:PERIODS|HOURS|HRS)?\b",
    re.IGNORECASE,
)
INLINE_NUMBER_RE = re.compile(r"\s+(?=(\d{1,2})\s*[.)]\s+[A-Z])")
TRAILING_HEADING_RE = re.compile(r"\s+(?:COURSE\s+CONTENTS?|SYLLABUS|CONTENTS?)\s*:?\s*$")
# "Case Study: IP address planning and subnetting" — a generic label names what kind of activity follows, not a topic;
# the whole phrase is the topic title (alone, "Case Study" told the student nothing; 2026-12-06 in-app test).
GENERIC_LABEL_RE = re.compile(r"^(?:case\s+stud(?:y|ies)|mini[\s-]?projects?|projects?|examples?|illustrations?|"
                              r"activit(?:y|ies)|demonstrations?|demos?)$", re.IGNORECASE)
PAIR_RE = re.compile(r"^\S+(?:\s\S+){0,3}\s+and\s+\S+(?:\s\S+){0,3}$", re.IGNORECASE)
INTRO_RE = re.compile(r"^(?:An?\s+)?(?:Introduction|Overview|Basics|Fundamentals)\s+(?:to|of)\s", re.IGNORECASE)
TOOLS_RE = re.compile(r"^\s*(?:AI\s+|Software\s+|Lab\s+)?Tools?(?:\s+used)?\s*[:\-–]\s*(.+)$", re.IGNORECASE)
NUMBERED_RE = re.compile(r"^\s*(?:\d{1,2}|[ivx]{1,4}|[a-h])\s*[.)]\s*(.+)$", re.IGNORECASE)
URL_RE = re.compile(
    r"(https?://\S+|www\.\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|edu|in|gov|io|co|net|ai)(?:/\S*)?)", re.I
)
NOISE_RE = re.compile(
    r"\b(head\s+of\s+the\s+department|hod|signature|chair(?:man|person)|dean|principal|board\s+of\s+studies|"
    r"approved|controller\s+of\s+examinations)\b",
    re.IGNORECASE,
)
SECTION_RES: list[tuple[str, re.Pattern[str]]] = [
    ("objectives", re.compile(r"^\s*(?:COURSE\s+)?OBJECTIVES?\b\s*[:\-–]?\s*(.*)$", re.IGNORECASE)),
    ("outcomes", re.compile(r"^\s*(?:COURSE\s+)?OUTCOMES?\b\s*[:\-–]?\s*(.*)$", re.IGNORECASE)),
    (
        "practicals",
        re.compile(
            r"^\s*(?:LIST\s+OF\s+)?(?:(?:LAB(?:ORATORY)?|PRACTICAL)\s+)?(?:EXPERIMENTS|EXERCISES)\b\s*[:\-–]?\s*(.*)$|"
            r"^\s*(?:PRACTICALS?|LAB(?:ORATORY)?\s+COMPONENT|PRACTICAL\s+COMPONENT)\b\s*[:\-–]?\s*(.*)$",
            re.IGNORECASE,
        ),
    ),
    ("textbooks", re.compile(r"^\s*TEXT\s*BOOKS?\b\s*[:\-–]?\s*(.*)$", re.IGNORECASE)),
    ("references", re.compile(r"^\s*REFERENCE(?:S|\s+BOOKS?)?\b\s*[:\-–]?\s*(.*)$", re.IGNORECASE)),
    ("web", re.compile(r"^\s*(?:WEB|ONLINE|E-?)\s*(?:REFERENCES?|RESOURCES?|LINKS|SOURCES)\b\s*[:\-–]?\s*(.*)$",
                       re.IGNORECASE)),
    ("ignore", re.compile(r"^\s*(?:CO\s*[-–]?\s*PO\b|EMPLOYABILITY|SKILL\s+DEVELOPMENT|"
                          r"ASSESSMENT\s+(?:PATTERN|METHODS?)|"
                          r"EVALUATION\s+PATTERN|MAPPING\s+OF)", re.IGNORECASE)),
]
LEADING_BULLET_RE = re.compile(r"^\s*(?:[\uf000-\uf0ff]\s*|(?:[•●▪‣*\-–—]+|\(?[a-z0-9]{1,2}[.)])\s+)", re.IGNORECASE)
ABBREVIATIONS = ("e.g.", "i.e.", "etc.", "vs.", "viz.", "Fig.", "fig.", "No.", "Dr.", "St.")
RESOURCE_KINDS = ("textbook", "reference", "web", "tool")

MAX_UNITS = 50
MAX_TOPICS_PER_UNIT = 80
MAX_LIST_ITEMS = 60


@dataclass
class ParsedTopic:
    title: str
    subtopics: list[str] = field(default_factory=list)


@dataclass
class ParsedUnit:
    number: int
    title: str
    hours: int | None
    topics: list[ParsedTopic] = field(default_factory=list)
    tools: list[str] = field(default_factory=list)


@dataclass
class ParsedOutcome:
    code: str
    description: str
    level: str | None = None


@dataclass
class ParsedResource:
    kind: str  # textbook | reference | web | tool
    text: str
    url: str | None = None


@dataclass
class ParsedCourse:
    course_code: str | None
    course_title: str | None
    regulation: str | None
    units: list[ParsedUnit] = field(default_factory=list)
    outcomes: list[ParsedOutcome] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    objectives: list[str] = field(default_factory=list)
    practicals: list[str] = field(default_factory=list)
    resources: list[ParsedResource] = field(default_factory=list)
    lecture: int | None = None
    tutorial: int | None = None
    practical: int | None = None
    credits: float | None = None
    theory_hours: int | None = None
    practical_hours: int | None = None

    @property
    def topic_count(self) -> int:
        return sum(len(u.topics) for u in self.units)

    def to_dict(self) -> dict:
        data = asdict(self)
        data["topic_count"] = self.topic_count
        return data


@dataclass
class ParseResult:
    courses: list[ParsedCourse]
    regulation: str | None
    warnings: list[str]


@dataclass
class _Header:
    start: int
    body_start: int
    code: str | None
    title: str | None
    ltpc: tuple[int, int, int, float] | None


# ------------------------------------------------------------------------------------- helpers
def normalise_text(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
    text = text.replace("­", "")  # soft hyphen
    text = re.sub(r"(\w)-\n([a-z])", r"\1\2", text)  # "seriali-\nzability" → "serializability"
    text = re.sub(r"(\w)-\n([A-Z])", r"\1-\2", text)  # "Alpha-\nBeta" → "Alpha-Beta"
    text = re.sub(r"[  ]+", " ", text)
    return text


def roman_to_int(token: str) -> int | None:
    token = token.upper()
    if token.isdigit():
        return int(token)
    if not token or any(ch not in ROMAN for ch in token):
        return None
    total, prev = 0, 0
    for ch in reversed(token):
        value = ROMAN[ch]
        total = total - value if value < prev else total + value
        prev = max(prev, value)
    return total


def _upper_ratio(text: str) -> float:
    letters = [c for c in text if c.isalpha()]
    return sum(c.isupper() for c in letters) / len(letters) if letters else 0.0


def clean_title(text: str) -> str:
    text = LEADING_BULLET_RE.sub("", text.strip())
    text = re.sub(r"\s+", " ", text).strip(" .;:,–—-")
    return text


def _clean_item(text: str, keep_end: bool = False) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    if keep_end:  # while an item is still being assembled, keep its trailing comma for the next wrapped line
        return re.sub(r"^[\[\]|•●▪-]+\s*", "", text)
    text = re.sub(r"^[\[\]|•●▪\uf000-\uf0ff]+\s*", "", text)
    return text.strip(" ;,")


def _split_outside_parentheses(text: str, sep: str) -> list[str]:
    parts, depth, current = [], 0, []
    for ch in text:
        if ch in "([{":
            depth += 1
        elif ch in ")]}" and depth:
            depth -= 1
        if ch == sep and depth == 0:
            parts.append("".join(current))
            current = []
        else:
            current.append(ch)
    parts.append("".join(current))
    return parts


def split_topics(body: str) -> list[ParsedTopic]:
    """Split a unit's free text into topics (and `Topic: a, b, c` subtopics)."""
    text = re.sub(r"\s+", " ", body).strip()
    if not text:
        return []
    protected = text
    for i, abbr in enumerate(ABBREVIATIONS):
        protected = protected.replace(abbr, f"\u0000{i}\u0000")
    # "Email protocols (SMTP – POP3 – IMAP)": a dash inside closed brackets belongs to the topic.
    protected = re.sub(r"\([^()]*\)", lambda m: re.sub(r"\s([–—-])\s", "\u0001\\1\u0001", m[0]), protected)
    # Segment boundaries: spaced dashes, semicolons, sentence ends.
    segments = re.split(r"\s+[–—-]\s+|;|\.\s+(?=[A-Z0-9(])|\.$", protected)

    def restore(s: str) -> str:
        for i, abbr in enumerate(ABBREVIATIONS):
            s = s.replace(f"\u0000{i}\u0000", abbr)
        return s.replace("\u0001", " ")

    topics: list[ParsedTopic] = []
    seen: set[str] = set()

    def add(title: str, subtopics: list[str] | None = None) -> None:
        title = clean_title(title)
        if len(title) < 3 or title.replace(" ", "").isdigit():
            return
        key = title.lower()
        if key in seen:
            return
        seen.add(key)
        subs = [s for s in (clean_title(x) for x in (subtopics or [])) if len(s) >= 2]
        topics.append(ParsedTopic(title=title[:400], subtopics=list(dict.fromkeys(subs))[:40]))

    def add_plain(segment: str) -> None:
        parts = [p for p in _split_outside_parentheses(segment, ",") if p.strip()]
        # "AI in healthcare, finance, and industry" is one topic (an inline enumeration), not three.
        inline_enumeration = (
            len(parts) > 1
            and re.match(r"^\s*(and|or)\s", parts[-1])
            and len(parts[0].split()) >= 3
            and all(len(p.split()) <= 3 for p in parts[1:])
        )
        if len(parts) > 1 and not inline_enumeration and all(len(p.split()) <= 10 for p in parts):
            for part in parts:
                add(_strip_conjunction(part))
        else:
            add(segment)

    for raw in segments:
        segment = restore(raw).strip()
        if not segment:
            continue
        # Run-on lists "Keys: a, b, SQL Basics: c, d" → one topic per "Label:" with its own subtopics.
        chunks = re.split(r",\s*(?=[A-Z][\w+#&/()\- ]{0,40}:\s)", segment)
        for chunk in chunks:
            head, sep, tail = chunk.partition(":")
            if sep and tail.strip():
                *standalone, label = _split_outside_parentheses(head, ",")
                if 0 < len(label.split()) <= 8:
                    for item in standalone:
                        add(_strip_conjunction(item))
                    items = [_strip_conjunction(x).strip() for x in _split_outside_parentheses(tail, ",") if x.strip()]
                    # "Switching techniques: Circuit and Packet switching, IPv4 and IPv6 addressing, Subnetting" —
                    # the label's own content is the pair; the longer items after it are topics of their own.
                    # "…, Data privacy, Introduction to Network Automation using Python" — an "Introduction to …"
                    # item (and what follows it) starts new topics too.
                    intro = next((k for k, x in enumerate(items) if k and INTRO_RE.match(x) and len(x.split()) >= 4),
                                 len(items))
                    items, after = items[:intro], items[intro:]
                    if GENERIC_LABEL_RE.match(label.strip()):
                        for item in items:
                            add(f"{label.strip()}: {item}")
                    elif len(items) >= 2 and PAIR_RE.match(items[0]) and any(len(x.split()) >= 3 for x in items[1:]):
                        add(label, [items[0]])
                        for item in items[1:]:
                            add(item)
                    else:
                        add(label, items)
                    for item in after:
                        add(item)
                    continue
            add_plain(chunk)
    return topics[:MAX_TOPICS_PER_UNIT]


def _strip_conjunction(text: str) -> str:
    return re.sub(r"^\s*(?:and|or)\s+", "", text)


def detect_regulation(text: str) -> str | None:
    for match in REGULATION_RE.finditer(text[:5000]):
        year = match.group(1) or match.group(2)
        if year:
            return f"R{year}"
    return None


def _ltpc(text: str) -> tuple[int, int, int, float] | None:
    m = LTPC_RE.search(text)
    if not m:
        return None
    lecture, tutorial, practical, credits = int(m.group(1)), int(m.group(2)), int(m.group(3)), float(m.group(4))
    if lecture > 12 or tutorial > 12 or practical > 20 or credits > 20:
        return None
    return lecture, tutorial, practical, credits


def _section(line: str) -> tuple[str, str] | None:
    """Return (section, rest-of-line) when the line is a section heading."""
    words = line.split()
    if len(words) > 12:
        return None
    for name, pattern in SECTION_RES:
        m = pattern.match(line)
        if not m:
            continue
        rest = next((g for g in m.groups() if g), "") or ""
        head = line[: len(line) - len(rest)] if rest else line
        # Headings are capitalised or short; "Outcomes of the survey were…" inside a unit is not a heading.
        if _upper_ratio(head) >= 0.6 or len(words) <= 8:
            return name, rest.strip()
    return None


def _bare_unit_heading(line: str) -> tuple[str, int] | None:
    """`DBMS FUNDAMENTALS AND DATA MODELS   9` — a capitalised heading ending with its hours."""
    if LTPC_RE.search(line) or NUMBERED_RE.match(line) or OUTCOME_RE.match(line) or TOTAL_RE.match(line):
        return None
    m = HOURS_TAIL_RE.match(line.strip())
    if not m:
        return None
    title, hours = clean_title(m.group(1)), int(m.group(2))
    letters = sum(c.isalpha() for c in title)
    if not (0 < hours <= 60) or letters < 6 or not (1 <= len(title.split()) <= 14) or _upper_ratio(title) < 0.85:
        return None
    return title, hours


# ------------------------------------------------------------------------------------- course parsing
def _course_window_ok(lines: list[str], i: int) -> bool:
    window = " ".join(lines[i + 1 : i + 14])
    if re.search(r"\b(UNIT|MODULE|OBJECTIVES?|L\s*T\s*P\s*C|SDG)\b", window, re.IGNORECASE):
        return True
    return bool(LTPC_RE.search(" ".join(lines[i + 1 : i + 3])))  # e.g. "SDG NO.4,9 … MANAGEMENT 3/0/2/4"


def _title_from(line: str) -> tuple[str | None, tuple[int, int, int, float] | None]:
    ltpc = _ltpc(line)
    text = SDG_RE.sub(" ", line)
    text = re.sub(r"\bL\s*T\s*P\s*C\b", " ", text)
    text = LTPC_RE.sub(" ", text)
    title = clean_title(text)
    if sum(c.isalpha() for c in title) >= 3 and _upper_ratio(title) >= 0.7 and not _section(title):
        return title, ltpc
    return None, ltpc


def _find_headers(lines: list[str]) -> list[_Header]:
    headers: list[_Header] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        code_only = CODE_ONLY_RE.match(line)
        one_line = COURSE_HEADER_RE.match(line) if not code_only else None
        is_header = one_line and _upper_ratio(one_line.group(2)) >= 0.7 and not UNIT_RE.match(line)
        if is_header and _course_window_ok(lines, i):
            title, ltpc = _title_from(one_line.group(2) + " " + line[one_line.end(2):])
            for nxt in lines[i + 1 : i + 3]:
                ltpc = ltpc or (_ltpc(nxt) if re.fullmatch(r"[\d\s/.]+", nxt.strip() or "x") else None)
            headers.append(_Header(i, i + 1, re.sub(r"\s+", "", one_line.group(1)), title, ltpc))
        elif code_only and _course_window_ok(lines, i):
            # Code alone on a line (table layouts); title, SDG goals and L-T-P-C follow on the next lines.
            title, ltpc, j, seen = None, None, i + 1, 0
            while j < len(lines) and seen < 3:
                nxt = lines[j].strip()
                j += 1
                if not nxt:
                    continue
                seen += 1
                if _section(nxt) or UNIT_RE.match(nxt):
                    j -= 1
                    break
                candidate, found = _title_from(nxt)
                ltpc = ltpc or found
                if candidate and not title:
                    title = candidate
                elif not candidate and not found and not SDG_RE.search(nxt):
                    j -= 1
                    break
            if title:
                headers.append(_Header(i, j, re.sub(r"\s+", "", code_only.group(1)), title, ltpc))
                i = j
                continue
        i += 1
    return headers


def _split_courses(lines: list[str]) -> list[tuple[_Header | None, list[str]]]:
    headers = _find_headers(lines)
    if not headers:
        return [(None, lines)]
    blocks: list[tuple[_Header | None, list[str]]] = []
    for idx, header in enumerate(headers):
        end = headers[idx + 1].start if idx + 1 < len(headers) else len(lines)
        blocks.append((header, lines[header.body_start : end]))
    return blocks


class _ListSection:
    """Collects numbered/bulleted items with wrapped continuation lines."""

    def __init__(self) -> None:
        self.items: list[str] = []
        self.numbered = False

    def add_line(self, line: str, *, starts_item: bool | None = None) -> None:
        line = TRAILING_HEADING_RE.sub("", line)
        if not line.strip():
            return
        lead = re.match(r"\s*(\d{1,2})\s*[.)]\s", line)
        if lead:
            # "1. Understand … 2. Analyse … 3. Apply …" on one line: one item each, when the numbers run in order
            expected, starts = int(lead.group(1)) + 1, [0]
            for cut in INLINE_NUMBER_RE.finditer(line):
                if int(cut.group(1)) == expected:
                    starts.append(cut.end())
                    expected += 1
            if len(starts) > 1:
                for a, b in zip(starts, [*starts[1:], len(line)], strict=True):
                    self._add(line[a:b].strip(), starts_item=True)
                return
        self._add(line, starts_item=starts_item)

    def _add(self, line: str, *, starts_item: bool | None = None) -> None:
        m = NUMBERED_RE.match(line)
        bullet = bool(re.match(r"^\s*[•●▪‣*\uf000-\uf0ff]", line))
        if m or bullet or starts_item or not self.items or (not self.numbered and starts_item is None):
            if m:
                self.numbered = True
            text = _clean_item(m.group(1) if m else LEADING_BULLET_RE.sub("", line) if bullet else line, keep_end=True)
            if text and len(self.items) < MAX_LIST_ITEMS:
                self.items.append(text)
        else:
            self.items[-1] = _clean_item(f"{self.items[-1]} {line}", keep_end=True)

    def result(self) -> list[str]:
        return [x for x in (_clean_item(i) for i in self.items) if x]


def _parse_block(header: _Header | None, lines: list[str], regulation: str | None) -> ParsedCourse:
    course = ParsedCourse(
        course_code=header.code if header else None,
        course_title=header.title if header else None,
        regulation=regulation,
    )
    if header and header.ltpc:
        course.lecture, course.tutorial, course.practical, course.credits = header.ltpc
    if course.course_code is None:
        m = re.search(rf"\b({COURSE_CODE})\b", "\n".join(lines[:15]))
        if m:
            course.course_code = re.sub(r"\s+", "", m.group(1))

    current: ParsedUnit | None = None
    body: list[str] = []
    section: str | None = None
    keyword_units = False
    pending_title = False
    outcome: ParsedOutcome | None = None
    lists = {name: _ListSection() for name in ("objectives", "practicals", "textbooks", "references", "web")}
    renumbered: list[str] = []

    def close_unit() -> None:
        nonlocal current, body
        if current is not None:
            current.topics = split_topics(" ".join(body))
            course.units.append(current)
        current, body = None, []

    def start_unit(number: int | None, title: str, hours: int | None) -> None:
        nonlocal current, pending_title, section, outcome
        close_unit()
        section, outcome = None, None
        previous = course.units[-1].number if course.units else 0
        if number is None or number <= previous:
            if number is not None:
                renumbered.append(str(number))
            number = previous + 1
        current = ParsedUnit(number=number, title=title, hours=hours)
        pending_title = not title

    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if NOISE_RE.search(line):
            close_unit()
            section = "ignore"
            continue

        unit_match = UNIT_RE.match(line)
        if unit_match and len(course.units) < MAX_UNITS:
            keyword_units = True
            rest = clean_title(unit_match.group(2))
            hours = None
            hm = HOURS_TAIL_RE.match(rest)
            if hm and 0 < int(hm.group(2)) <= 60:
                rest, hours = clean_title(hm.group(1)), int(hm.group(2))
            start_unit(roman_to_int(unit_match.group(1)), rest, hours)
            continue

        total = TOTAL_RE.match(line)
        if total:
            close_unit()
            kind, value = (total.group(1) or "").lower(), int(total.group(2))
            if kind.startswith(("lab", "practical")) or (not kind and section == "practicals"):
                course.practical_hours = course.practical_hours or value
            elif course.theory_hours is None:
                course.theory_hours = value
            section = None if section != "practicals" else "after_practicals"
            continue

        heading = _section(line)
        if heading:
            close_unit()
            section, rest = heading
            outcome = None
            if section == "practicals" and rest:
                tools = TOOLS_RE.search(rest.strip("() ")) or re.search(r"Tools?\s*[:\-–]\s*([^)]+)", rest, re.I)
                if tools:
                    course.resources += [ParsedResource("tool", t) for t in _split_list(tools.group(1))]
            elif section in lists and rest and section != "outcomes":
                lists[section].add_line(rest)
            continue

        if not keyword_units and section in (None, "objectives", "after_practicals") and len(course.units) < MAX_UNITS:
            bare = _bare_unit_heading(line)
            if bare:
                start_unit(None, bare[0], bare[1])
                continue

        if current is not None:
            # Hours printed on their own line right after the heading (table/OCR layouts): `UNIT I – AI` then `6`.
            if not body and current.hours is None and re.fullmatch(r"\d{1,2}", line) and 0 < int(line) <= 60:
                current.hours = int(line)
                continue
            if pending_title and len(line.split()) <= 12 and _upper_ratio(line) >= 0.6:
                hm = HOURS_TAIL_RE.match(line)
                if hm and 0 < int(hm.group(2)) <= 60:
                    current.title, current.hours = clean_title(hm.group(1)), current.hours or int(hm.group(2))
                else:
                    current.title = clean_title(line)
                pending_title = False
                continue
            pending_title = False
            tools = TOOLS_RE.match(line)
            if tools:
                current.tools += [t for t in _split_list(tools.group(1)) if t not in current.tools]
                continue
            body.append(line)
            continue

        if section in ("practicals", "textbooks", "references", "objectives"):
            starts = True if section == "objectives" and re.match(r"^\s*To\s", line) else None
            lists[section].add_line(line, starts_item=starts)
            continue
        if section == "web":
            url = URL_RE.search(line)
            if url and (NUMBERED_RE.match(line) or not lists["web"].items or URL_RE.search(lists["web"].items[-1])):
                lists["web"].add_line(line, starts_item=True)
            elif lists["web"].items and not URL_RE.search(lists["web"].items[-1]):
                lists["web"].add_line(line, starts_item=False)
            continue
        if section == "ignore":
            continue

        om = OUTCOME_RE.match(line)
        if om:
            code = re.sub(r"[\s-]+", "", om.group(1)).upper()
            outcome = ParsedOutcome(code=code, description=clean_title(om.group(2)))
            course.outcomes.append(outcome)
            continue
        if (
            section == "outcomes"
            and outcome is not None
            and not line.lower().startswith(("at the end", "on completion", "upon completion", "students"))
        ):
            outcome.description = clean_title(f"{outcome.description} {line}")[:1000]
    close_unit()

    for o in course.outcomes:
        level = LEVEL_TAIL_RE.search(o.description)
        if level and len(o.description[: level.start()].split()) >= 4:
            o.level = (level.group(1) or level.group(2)).upper().replace(" ", "")
            o.description = clean_title(o.description[: level.start()])
    # Where a syllabus writes Apply as "AP" (Anna University: R, U, AP, A, E, C), a bare "A" is Analyse.
    if any(o.level == "AP" for o in course.outcomes):
        for o in course.outcomes:
            if o.level == "A":
                o.level = "AN"
    course.objectives = lists["objectives"].result()
    course.practicals = lists["practicals"].result()
    for kind, name in (("textbook", "textbooks"), ("reference", "references")):
        course.resources += [ParsedResource(kind, text) for text in lists[name].result()]
    for text in lists["web"].result():
        url = URL_RE.search(text)
        if url:
            link = url.group(1).rstrip(".,;)")
            course.resources.append(ParsedResource("web", text, link if "://" in link else f"https://{link}"))

    # Quality warnings — never silently guess.
    for unit in course.units:
        if not unit.title:
            unit.title = f"Unit {unit.number}"
            course.warnings.append(f"Unit {unit.number} has no title; please name it.")
        if not unit.topics:
            course.warnings.append(f"Unit {unit.number} has no detected topics.")
    if renumbered:
        course.warnings.append(
            "Some unit numbers were repeated or out of order and were renumbered. Check the units."
        )
    numbers = [u.number for u in course.units]
    if numbers and numbers != list(range(1, len(numbers) + 1)):
        course.warnings.append(f"Unit numbers are not sequential ({', '.join(map(str, numbers))}).")
    if not course.units:
        course.warnings.append("No units were detected.")
    if not course.course_code:
        course.warnings.append("No course code was detected.")
    return course


def _split_list(text: str) -> list[str]:
    return [p for p in (clean_title(x) for x in re.split(r"[,;]", text)) if len(p) >= 2][:30]


def parse_syllabus(text: str) -> ParseResult:
    text = normalise_text(text)
    regulation = detect_regulation(text)
    lines = text.split("\n")
    blocks = _split_courses(lines)
    courses = [_parse_block(header, block, regulation) for header, block in blocks]
    useful = [c for c in courses if c.units] or courses[:1]
    warnings = []
    if not any(c.units for c in courses):
        warnings.append("No unit structure was found. Check the text, or add units manually.")
    if regulation is None:
        warnings.append("No regulation / curriculum version was detected.")
    return ParseResult(courses=useful, regulation=regulation, warnings=warnings)
