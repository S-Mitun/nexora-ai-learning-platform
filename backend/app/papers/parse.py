"""Read the questions and their marks out of a past paper's page text (21R, feature 7). Rules only, no AI.

Works from the pages Nexora has already extracted. It knows how boards and universities write papers:
* sections ("PART A (10 x 2 = 20 marks)", "SECTION B", "each question carries 3 marks"), in English, Tamil and Telugu;
* question numbers that run on (1, 2, 3 ...), so a number inside a sentence is not taken for a question;
* parts with their own marks ("11. (a) (i) ... (8)  (ii) ... (5)  Or  (b) ... (13)");
* options of a multiple choice question, which look like parts but carry no marks: they stay in the question;
* course outcome and Bloom codes after a question (CO2, K3, BL4), which are not marks;
* general instructions, which are numbered too but are no questions.

Marks that are not printed stay None. Nothing is guessed.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

MAX_QUESTIONS = 200
MAX_TEXT = 4000
NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
                "ten": 10}
_MARK_WORD = r"(?:marks?|mks?|m|மதிப்பெண்(?:கள்)?|మార్కులు|మార్కు)"
_SECTION = re.compile(
    r"^\W{0,3}(part|section|பகுதி|பிரிவு|విభాగం|భాగం)\s*[-–—:.]{0,2}\s*[\"'“(]?"
    r"([A-H]|[IVX]{1,4}|\d{1,2}|[அ-ஔ]|[అ-ఔ])(?=\W|$)[\"'”)]?(.*)$", re.IGNORECASE)
_TIMES = re.compile(r"(\d{1,3})\s*[x×X*]\s*(\d{1,3})\s*=\s*(\d{1,3})")
_EACH = re.compile(
    rf"(?:carr(?:y|ies|ying)\s+(\d{{1,2}}|{'|'.join(NUMBER_WORDS)})\s*marks?)"
    rf"|(?:(?:of\s+)?(\d{{1,2}}|{'|'.join(NUMBER_WORDS)})\s*marks?\s+each)", re.IGNORECASE)
_OR = re.compile(r"^\W*(or|அல்லது|లేదా)\W*$", re.IGNORECASE)
_MAIN = re.compile(r"^(?:Q(?:uestion|n)?\.?\s*(?:no\.?)?\s*)?(\d{1,3})\s*([.):\]]+|\s)\s*(?=\S|$)(.*)$", re.IGNORECASE)
_LETTER = re.compile(r"^\(?([a-h])\s*[).]\s*(.*)$")
_ROMAN = re.compile(r"^\(?(viii|vii|iii|iv|vi|ix|ii|i|v|x)\s*[).]\s*(.*)$")
_INSTRUCTIONS = re.compile(r"^\W*(general\s+instructions?|instructions?(\s+to\s+(the\s+)?(candidates|students))?"
                           r"|read\s+the\s+following\s+instructions?.*)\W*$", re.IGNORECASE)
_TOTAL = re.compile(r"(?:max(?:imum|\.)?\s*(?:marks?)?|total\s+marks?|மொத்த\s+மதிப்பெண்(?:கள்)?|గరిష్ట\s+మార్కులు)\s*"
                    r"[:=\-–]?\s*(\d{2,3})\b", re.IGNORECASE)
_CODE = r"(?:CO|K|BT?L?|L|PO|RBT|C)\s*-?\s*\d(?:\s*,\s*(?:CO|K|PO)?\s*\d)*"
_TAIL_CODES = re.compile(rf"[\s,|/]*[\[(]?\s*{_CODE}\s*[\])]?\s*$")
_TAIL_MARKS = re.compile(rf"[\[(]\s*(\d{{1,3}}(?:\s*\+\s*\d{{1,3}})*)\s*{_MARK_WORD}?\s*[\])]\s*\.?$", re.IGNORECASE)
_TAIL_WORDS = re.compile(rf"(?<![\d.])(\d{{1,3}})\s*{_MARK_WORD}\s*[.)\]]?$", re.IGNORECASE)
_TAIL_BARE = re.compile(r"(?<![\w.=+*/^-])(\d{1,3})$")
_NOISE = re.compile(r"^\W*(p\.?\s*t\.?\s*o\.?|page\s+\d+(\s+of\s+\d+)?|\d{1,3}\s*\|\s*p\s*a\s*g\s*e|reg(ister|istration)?"
                    r"\.?\s*(no|number).*|roll\s*no.*|answer\s+(all|any)\b.*|\*+|-+|_+)\W*$", re.IGNORECASE)


@dataclass
class Question:
    label: str  # "11 a ii"
    text: str
    marks: float | None
    page: int
    section: str | None = None
    choice: str | None = None  # questions with the same value are "either, or"


@dataclass
class Paper:
    questions: list[Question]
    total_marks: int | None
    sections: list[dict[str, object]] = field(default_factory=list)


@dataclass
class _Node:
    key: str
    page: int
    lines: list[str] = field(default_factory=list)
    marks: float | None = None
    children: list[_Node] = field(default_factory=list)
    alternative: int = 0  # counts up after every "Or"

    def add(self, line: str) -> None:
        rest, marks = take_marks(line)
        if rest:
            self.lines.append(rest)
        if marks is not None:
            self.marks = (self.marks or 0) + marks

    @property
    def text(self) -> str:
        return " ".join(" ".join(self.lines).split())

    def any_marks(self) -> bool:
        return self.marks is not None or any(c.any_marks() for c in self.children)

    def whole(self) -> str:
        """The text with every part folded in."""
        parts = [self.text, *(f"({c.key}) {c.whole()}" for c in self.children)]
        return " ".join(p for p in parts if p)


@dataclass
class _Section:
    name: str | None
    each: float | None = None
    factors: tuple[int, int] | None = None  # "10 x 2 = 20"
    mains: list[_Node] = field(default_factory=list)

    def marks_each(self) -> float | None:
        if self.each is not None:
            return self.each
        if self.factors is None:
            return None
        count, marks = self.factors
        n = len(self.mains)
        # "10 x 2 = 20" is written as number x marks; a few papers turn it round, which the number of questions shows
        return float(count if n == marks and n != count else marks)


def take_marks(line: str) -> tuple[str, float | None]:
    """A line without the marks (and outcome codes) at its end, and the marks. "Explain push. (8)" to (..., 8)."""
    text, codes = line.rstrip(), False
    for _ in range(4):
        m = _TAIL_CODES.search(text)
        if not m or m.start() == 0:
            break
        text, codes = text[: m.start()].rstrip(), True
    for pattern in (_TAIL_MARKS, _TAIL_WORDS, _TAIL_BARE if codes else None):
        m = pattern.search(text) if pattern else None
        if m:
            marks = sum(int(x) for x in re.findall(r"\d+", m.group(1)))
            if 0 < marks <= 100:
                rest = text[: m.start()].rstrip()
                for _ in range(4):  # "CO1 K2 (8)": codes can stand before the marks too
                    c = _TAIL_CODES.search(rest)
                    if not c or c.start() == 0:
                        break
                    rest = rest[: c.start()].rstrip()
                return rest, float(marks)
    return (text if codes else line.rstrip()), None


def _number(word: str) -> float:
    return float(NUMBER_WORDS.get(word.lower()) or word)


def _section_marks(text: str) -> tuple[float | None, tuple[int, int] | None]:
    each = _EACH.search(text)
    if each:
        return _number(each.group(1) or each.group(2)), None
    t = _TIMES.search(text)
    if t and int(t.group(1)) * int(t.group(2)) == int(t.group(3)):
        return None, (int(t.group(1)), int(t.group(2)))
    return None, None


def _is_header(match: re.Match[str], line: str) -> bool:
    """A heading, not a sentence that starts with "Section A": short, or with the marks of the section."""
    return len(line) <= 45 or bool(_TIMES.search(line)) or not re.search(
        r"\b(consists?|contains?|has|have|comprises?|is|are|questions?\s+\d)\b", match.group(3), re.IGNORECASE)


def parse(pages: Iterable[tuple[int, str]]) -> Paper:
    """Pages as (number, text), in order."""
    sections = [_Section(None)]
    promised: dict[str, tuple[float | None, tuple[int, int] | None]] = {}  # marks named in the instructions
    total: int | None = None
    last, fresh = 0, True  # the newest question number; fresh: a section has just begun, numbers may start again at 1
    in_instructions, instruction_number = False, 0
    main: _Node | None = None
    leaf: _Node | None = None

    for page, text in pages:
        for raw in text.splitlines():
            line = " ".join(raw.split())
            if not line:
                continue
            if total is None and (m := _TOTAL.search(line)):
                total = int(m.group(1))
            number = _MAIN.match(line)
            head = _SECTION.match(number.group(3) if in_instructions and number else line)
            if head and (marks := _section_marks(line)) != (None, None) and not _is_header(head, line):
                promised[head.group(2).upper()] = marks
                continue
            if head and _is_header(head, line):
                each, factors = _section_marks(line)
                if each is None and factors is None:
                    each, factors = promised.get(head.group(2).upper(), (None, None))
                name = f"{head.group(1).title()} {head.group(2).upper()}"
                sections.append(_Section(name, each, factors))
                fresh, in_instructions, main, leaf = True, False, None, None
                continue
            if _INSTRUCTIONS.match(line):
                in_instructions, instruction_number = True, 0
                continue
            if in_instructions:
                n = int(number.group(1)) if number else None
                if n != 1 or instruction_number == 1:
                    instruction_number = n if n == instruction_number + 1 else instruction_number
                    continue
                if instruction_number == 0 and not _ends_instructions(line):
                    instruction_number = 1
                    continue
                in_instructions = False  # numbering starts again at 1: the questions begin
            here = sections[-1]
            if fresh and not here.mains and main is None:  # "Answer ALL questions (10 x 2 = 20)" under the heading
                each, factors = _section_marks(line)
                if (each or factors) and not (number and number.group(1) == "1" and each):
                    here.each, here.factors = here.each or each, here.factors or factors
                    continue
            if _NOISE.match(line):
                continue
            if _OR.match(line):
                if main is not None:
                    main.alternative += 1
                    leaf = None
                continue
            if number and _is_next(int(number.group(1)), number.group(2), number.group(3), last, fresh):
                last, fresh = int(number.group(1)), False
                main = leaf = _Node(str(last), page)
                here.mains.append(main)
                line = number.group(3)
            elif main is None:
                continue  # title, date and the like before the first question
            leaf = _place(main, leaf, line, page)
    return Paper([q for s in sections for q in _flatten(s)][:MAX_QUESTIONS], total,
                 [{"name": s.name, "questions": len(s.mains), "marks_each": s.marks_each()} for s in sections
                  if s.mains])


def _ends_instructions(line: str) -> bool:
    """A "1." directly after the heading belongs to the instructions unless it asks something."""
    return line.endswith("?") or take_marks(line)[1] is not None


def _is_next(n: int, mark: str, rest: str, last: int, fresh: bool) -> bool:
    if fresh and mark.strip():  # a new section starts at 1 again, or goes on ("PART B  11. ...")
        return n == 1 or last < n <= last + 60
    if not mark.strip():  # no dot after the number: only the exact next one, and a sentence after it
        return n == last + 1 and bool(re.match(r"[A-Z(஀-౿]", rest))
    return last < n <= last + 3  # a number or two may be lost in a scan


def _place(main: _Node, leaf: _Node | None, line: str, page: int) -> _Node:
    """Put a line where it belongs inside the question; returns the part that is open now."""
    letter = _LETTER.match(line)
    if letter:
        key = letter.group(1)
        expected = chr(ord(main.children[-1].key[0]) + 1) if main.children else "a"
        if key == expected or (key == "a" and main.alternative and main.children):
            child = _Node(key, page, alternative=main.alternative)
            main.children.append(child)
            roman = _ROMAN.match(letter.group(2))
            if roman and roman.group(1) == "i":
                child.children.append(_Node("i", page))
                child.children[-1].add(roman.group(2))
                return child.children[-1]
            child.add(letter.group(2))
            return child
    roman = _ROMAN.match(line)
    if roman:
        parent = main.children[-1] if main.children and len(main.children[-1].key) == 1 and \
            main.children[-1].alternative == main.alternative and main.children[-1].key not in ("i", "v", "x") else main
        order = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]
        done = [c.key for c in parent.children if c.alternative == main.alternative or parent is not main]
        if roman.group(1) == order[min(len(done), 9)] and all(k in order for k in done):
            child = _Node(roman.group(1), page, alternative=main.alternative)
            parent.children.append(child)
            child.add(roman.group(2))
            return child
    if leaf is None:  # after "Or" without a letter: another question with the same number
        leaf = _Node("or", page, alternative=main.alternative)
        main.children.append(leaf)
    leaf.add(line)
    return leaf


def _flatten(section: _Section) -> list[Question]:
    out: list[Question] = []
    each = section.marks_each()

    def put(label: str, text: str, marks: float | None, page: int, choice: str | None) -> None:
        text = text[:MAX_TEXT].strip()
        if len(re.findall(r"\w", text)) >= 5:  # a stray number or symbol is no question
            out.append(Question(label, text, marks, page, section.name, choice))

    for m in section.mains:
        choice = m.key if m.alternative else None
        if not choice and not any(c.any_marks() for c in m.children):
            put(m.key, m.whole(), m.marks if m.marks is not None else each, m.page, None)  # options, or parts together
            continue
        kids = m.children
        if choice and m.text and all(c.alternative > 0 for c in kids):  # "21. ... Or ...": the first has no letter
            put(m.key, m.text, m.marks if m.marks is not None else each, m.page, choice)
            stem = ""
        else:
            stem = m.text
        for c in kids:
            label = f"{m.key} {c.key}"
            if any(g.marks is not None for g in c.children):
                for g in c.children:
                    put(f"{label} {g.key}", f"{stem} {c.text} {g.whole()}", g.marks, g.page, choice)
            else:
                put(label, f"{stem} {c.whole()}", c.marks if c.marks is not None else each if choice else None, c.page,
                    choice)
    return out
