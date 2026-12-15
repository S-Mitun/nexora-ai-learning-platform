"""Citation checks: every [S#] in an answer must point at a source that was really given to the model.

Unknown ids are removed (the model invented them). An answer is "from your materials" only when at least one real
citation remains. The notes mode shows only what the sources say; the syllabus mode may also answer from general
knowledge: with a "Beyond your materials" part it is "mixed", without any real citation it is "general".
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.assistant import modes
from app.assistant.prompts import BEYOND
from app.rag.terms import STOPWORDS  # question/filler words in en/ta/te

_CITE = re.compile(r"\[\s*(S\d{1,2})\s*\]")
# what models actually write: 【S2】, [S1, S2], [S1; S3], [S2†L3-L5] — all become [S1][S2]
_LOOSE = re.compile(r"[\[【]\s*(S\d{1,2}(?:[^\]】\n]{0,40}?))\s*[\]】]")
_ID = re.compile(r"S\d{1,2}")
_WORD = re.compile(r"[\wऀ-෿]{4,}", re.UNICODE)
_NOT_FOUND = "NOT_IN_SOURCES"
SUPPORT_EACH = 0.2  # share of the answer's content words one source must contain to be credited
SUPPORT_TOTAL = 0.4  # share the credited sources must cover together


def _content(text: str) -> set[str]:
    return {w for w in (x.lower() for x in _WORD.findall(text)) if w not in STOPWORDS}


def normalise(text: str) -> str:
    return _LOOSE.sub(lambda m: "".join(f"[{i}]" for i in dict.fromkeys(_ID.findall(m.group(1)))), text)


def supported_by(text: str, sources: dict[str, str]) -> list[str]:
    """Sources that really contain an uncited answer's content (word overlap), best first; [] if not well supported.
    Used only when the model forgot to cite: the answer is credited to the passages it demonstrably came from."""
    words = _content(text)
    if len(words) < 5:
        return []
    bags = {ref: _content(body) for ref, body in sources.items()}
    ranked = sorted(((len(words & b) / len(words), ref) for ref, b in bags.items()), reverse=True)
    picked, covered = [], set()
    for share, ref in ranked[:3]:
        if share >= SUPPORT_EACH:
            picked.append(ref)
            covered |= words & bags[ref]
    return picked if len(covered) / len(words) >= SUPPORT_TOTAL else []


@dataclass
class Checked:
    text: str
    cited: list[str]  # source ids actually used, in order of first use
    grounding: str  # materials | mixed | general | none
    removed: list[str]  # invented ids that were dropped


def not_in_sources(text: str) -> bool:
    return text.strip().strip(".").upper().startswith(_NOT_FOUND)


def check(text: str, valid: set[str], *, mode: str, sources: dict[str, str] | None = None) -> Checked:
    """`sources` (id → text) lets an answer that forgot its citations be credited to the passages it came from."""
    notes = modes.canonical(mode) == modes.NOTES
    if not_in_sources(text):
        return Checked("", [], "none", [])
    text = normalise(text)
    if sources and not _CITE.search(text.partition(BEYOND)[0]):
        refs = supported_by(text.partition(BEYOND)[0], {k: v for k, v in sources.items() if k in valid})
        if refs:
            head, sep, tail = text.partition(BEYOND)
            text = head.rstrip() + " " + "".join(f"[{r}]" for r in refs) + ("\n\n" + sep + tail if sep else "")
    cited: list[str] = []
    removed: list[str] = []

    def keep(m: re.Match[str]) -> str:
        ref = m.group(1).upper()
        if ref in valid:
            if ref not in cited:
                cited.append(ref)
            return f"[{ref}]"
        removed.append(ref)
        return ""

    head, sep, tail = text.partition(BEYOND)
    if notes:  # "from your notes only": general knowledge is never shown, even if the model adds it
        sep, tail = "", ""
    head = _CITE.sub(keep, head)
    tail = _CITE.sub("", tail)  # the general-knowledge part never carries material citations
    clean = re.sub(r"[ \t]+([.,;:])", r"\1", head + sep + tail).strip()
    beyond = bool(sep) and bool(tail.strip())
    if notes:
        grounding = "materials" if cited else "none"
    elif cited:
        grounding = "mixed" if beyond else "materials"
    else:
        grounding = "general"
    return Checked(clean, cited, grounding, removed)


def split_for_translation(text: str) -> list[tuple[str, list[str]]]:
    """Paragraphs (or list items) with their citations taken out, so translation cannot damage them.
    Each citation goes back at the end of the same paragraph after translating."""
    out: list[tuple[str, list[str]]] = []
    for block in re.split(r"\n{2,}", text):
        refs = [m.group(1) for m in _CITE.finditer(block)]
        text = re.sub(r"[ \t]+([.,;:])", r"\1", _CITE.sub("", block)).rstrip()  # "acts [S1]." → "acts."
        out.append((text, list(dict.fromkeys(refs))))
    return out


def join_translated(parts: list[tuple[str, list[str]]]) -> str:
    return "\n\n".join(t + ("" if not refs else " " + "".join(f"[{r}]" for r in refs)) for t, refs in parts)
