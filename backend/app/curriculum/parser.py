"""Deterministic syllabus parser (Syllabus Intelligence, 07R).

Turns raw syllabus text (pasted, or extracted from a university PDF/DOCX) into a canonical structure:
course → units → topics → subtopics, plus course outcomes, course code and regulation.

It is rule-based on purpose: the result is explainable, reproducible and testable, and every
uncertainty is reported as a warning instead of being guessed. Typical Indian university layouts are
supported, for example:

    CS3492  DATABASE MANAGEMENT SYSTEMS          L T P C  3 0 0 3
    UNIT I   RELATIONAL DATABASES                 10
    Purpose of Database System – Views of data – Data Models – ...
    COURSE OUTCOMES:
    CO1: Model an application's data requirements using conceptual modeling ...
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import asdict, dataclass, field

ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}

COURSE_CODE = r"[A-Z]{2,5}\s?\d{3,5}[A-Z]?"
COURSE_HEADER_RE = re.compile(
    rf"^\s*({COURSE_CODE})\s+([A-Z][A-Za-z0-9&,'/().:\- ]{{3,}}?)(?:\s+L\s*T\s*P\s*C.*|\s+\d(?:\s+\d){{2,3}}(?:\.\d)?)?\s*$"  # noqa: E501
)
UNIT_RE = re.compile(r"^\s*(?:UNIT|Unit|MODULE|Module)\s*[-–—:.]?\s*([IVXLC]+|\d{1,2})\b\s*[-–—:.)]?\s*(.*)$")
HOURS_TAIL_RE = re.compile(r"^(.*?)[\s:–—-]+(\d{1,2})\s*(?:hrs?\.?|hours?|periods?|L)?\s*$", re.IGNORECASE)
REGULATION_RE = re.compile(
    r"\b(?:REGULATIONS?\s*[:\-]?\s*)?\bR\s?-?\s?(20\d{2})\b|\bREGULATIONS?\s*[:\-]?\s*(20\d{2})\b", re.IGNORECASE
)
OUTCOME_RE = re.compile(r"^\s*(CO\s?\d{1,2})\s*[:.\-–)]?\s+(.+)$", re.IGNORECASE)
STOP_RE = re.compile(
    r"^\s*(COURSE\s+OBJECTIVES?|OBJECTIVES?|COURSE\s+OUTCOMES?|OUTCOMES?|TEXT\s*BOOKS?|REFERENCES?|REFERENCE\s+BOOKS?|"
    r"WEB\s+REFERENCES?|ONLINE\s+RESOURCES?|LIST\s+OF\s+EXPERIMENTS|PRACTICAL\s+EXERCISES|LAB(?:ORATORY)?\s+COMPONENT|"
    r"TOTAL\s*[:\-]?\s*\d+\s*(?:PERIODS|HOURS)|CO\s*[-–]?\s*PO\s+MAPPING|EMPLOYABILITY|SKILL\s+DEVELOPMENT)\b",
    re.IGNORECASE,
)
OUTCOME_SECTION_RE = re.compile(r"^\s*(COURSE\s+OUTCOMES?|OUTCOMES?)\b", re.IGNORECASE)
LEADING_BULLET_RE = re.compile(r"^\s*(?:[•●▪‣*•\-–—]+|\(?[a-z0-9]{1,2}[.)])\s+", re.IGNORECASE)
ABBREVIATIONS = ("e.g.", "i.e.", "etc.", "vs.", "viz.", "Fig.", "fig.", "No.", "Dr.", "St.")

MAX_UNITS = 50
MAX_TOPICS_PER_UNIT = 80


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


@dataclass
class ParsedOutcome:
    code: str
    description: str


@dataclass
class ParsedCourse:
    course_code: str | None
    course_title: str | None
    regulation: str | None
    units: list[ParsedUnit] = field(default_factory=list)
    outcomes: list[ParsedOutcome] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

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


# ------------------------------------------------------------------------------------- helpers
def normalise_text(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
    text = text.replace("­", "")  # soft hyphen
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)  # words hyphenated across lines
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
    # Segment boundaries: spaced dashes, semicolons, sentence ends.
    segments = re.split(r"\s+[–—-]\s+|;|\.\s+(?=[A-Z0-9(])|\.$", protected)

    def restore(s: str) -> str:
        for i, abbr in enumerate(ABBREVIATIONS):
            s = s.replace(f"\u0000{i}\u0000", abbr)
        return s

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

    for raw in segments:
        segment = restore(raw).strip()
        if not segment:
            continue
        head, sep, tail = segment.partition(":")
        if sep and 0 < len(head.split()) <= 8 and tail.strip():
            add(head, _split_outside_parentheses(tail, ","))
            continue
        parts = [p for p in _split_outside_parentheses(segment, ",") if p.strip()]
        if len(parts) > 1 and all(len(p.split()) <= 10 for p in parts):
            for part in parts:
                add(part)
        else:
            add(segment)
    return topics[:MAX_TOPICS_PER_UNIT]


def detect_regulation(text: str) -> str | None:
    for match in REGULATION_RE.finditer(text[:5000]):
        year = match.group(1) or match.group(2)
        if year:
            return f"R{year}"
    return None


# ------------------------------------------------------------------------------------- course parsing
def _split_courses(lines: list[str]) -> list[tuple[str | None, str | None, list[str]]]:
    headers: list[tuple[int, str, str]] = []
    for i, line in enumerate(lines):
        m = COURSE_HEADER_RE.match(line)
        if m and _upper_ratio(m.group(2)) >= 0.7 and not UNIT_RE.match(line):
            # A real course header is followed (soon) by objectives/units, not by another header.
            window = " ".join(lines[i + 1 : i + 12])
            if re.search(r"\b(UNIT|MODULE|OBJECTIVES?|L\s*T\s*P\s*C)\b", window, re.IGNORECASE):
                headers.append((i, re.sub(r"\s+", "", m.group(1)), clean_title(m.group(2))))
    if not headers:
        return [(None, None, lines)]
    blocks = []
    for idx, (start, code, title) in enumerate(headers):
        end = headers[idx + 1][0] if idx + 1 < len(headers) else len(lines)
        blocks.append((code, title, lines[start + 1 : end]))
    return blocks


def _parse_block(code: str | None, title: str | None, lines: list[str], regulation: str | None) -> ParsedCourse:
    course = ParsedCourse(course_code=code, course_title=title, regulation=regulation)
    if code is None:
        top = "\n".join(lines[:15])
        m = re.search(rf"\b({COURSE_CODE})\b", top)
        if m:
            course.course_code = re.sub(r"\s+", "", m.group(1))

    current: ParsedUnit | None = None
    body: list[str] = []
    in_outcomes = False
    pending_title = False
    outcome: ParsedOutcome | None = None

    def close_unit() -> None:
        nonlocal current, body
        if current is not None:
            current.topics = split_topics(" ".join(body))
            course.units.append(current)
        current, body = None, []

    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        unit_match = UNIT_RE.match(line)
        if unit_match and len(course.units) < MAX_UNITS:
            close_unit()
            in_outcomes, outcome = False, None
            number = roman_to_int(unit_match.group(1)) or len(course.units) + 1
            rest = clean_title(unit_match.group(2))
            hours = None
            hm = HOURS_TAIL_RE.match(rest)
            if hm and 0 < int(hm.group(2)) <= 60:
                rest, hours = clean_title(hm.group(1)), int(hm.group(2))
            current = ParsedUnit(number=number, title=rest, hours=hours)
            pending_title = not rest
            continue
        if STOP_RE.match(line):
            close_unit()
            in_outcomes = bool(OUTCOME_SECTION_RE.match(line))
            outcome = None
            continue
        if current is not None:
            if pending_title and len(line.split()) <= 12 and _upper_ratio(line) >= 0.6:
                hm = HOURS_TAIL_RE.match(line)
                if hm and 0 < int(hm.group(2)) <= 60:
                    current.title, current.hours = clean_title(hm.group(1)), current.hours or int(hm.group(2))
                else:
                    current.title = clean_title(line)
                pending_title = False
                continue
            pending_title = False
            body.append(line)
            continue
        om = OUTCOME_RE.match(line)
        if om:
            outcome = ParsedOutcome(code=re.sub(r"\s+", "", om.group(1)).upper(), description=clean_title(om.group(2)))
            course.outcomes.append(outcome)
            continue
        if (
            in_outcomes
            and outcome is not None
            and not line.lower().startswith(("at the end", "on completion", "upon completion"))
        ):
            outcome.description = clean_title(f"{outcome.description} {line}")[:1000]
    close_unit()

    # Quality warnings — never silently guess.
    for unit in course.units:
        if not unit.title:
            unit.title = f"Unit {unit.number}"
            course.warnings.append(f"Unit {unit.number} has no title; please name it.")
        if not unit.topics:
            course.warnings.append(f"Unit {unit.number} has no detected topics.")
    numbers = [u.number for u in course.units]
    if numbers and numbers != list(range(1, len(numbers) + 1)):
        course.warnings.append(f"Unit numbers are not sequential ({', '.join(map(str, numbers))}).")
    if not course.units:
        course.warnings.append("No units were detected.")
    if not course.course_code:
        course.warnings.append("No course code was detected.")
    return course


def parse_syllabus(text: str) -> ParseResult:
    text = normalise_text(text)
    regulation = detect_regulation(text)
    lines = text.split("\n")
    blocks = _split_courses(lines)
    courses = [_parse_block(code, title, block, regulation) for code, title, block in blocks]
    useful = [c for c in courses if c.units] or courses[:1]
    warnings = []
    if not any(c.units for c in courses):
        warnings.append("No unit structure was found. Check the text, or add units manually.")
    if regulation is None:
        warnings.append("No regulation / curriculum version was detected.")
    return ParseResult(courses=useful, regulation=regulation, warnings=warnings)
